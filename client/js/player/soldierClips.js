// client/js/player/soldierClips.js
// Qué clip del soldado reproducir según el estado de juego (módulo puro: se prueba en Node).
// La ruta relativa a shared/ funciona en Node y en el navegador (donde ../../../shared/ se resuelve a /shared/).

import { PLAYER_STATE, MOVE_MODE, SWIM_CONFIG } from '../../../shared/config.js';
import { VAULT_DURATION } from '../../../shared/physics/vault.js';
import { LOCO8_CLIPS } from './loco8.data.js';
import { PARKOUR_CLIPS, PARKOUR_CLIP_DURATION, LANDING_CLIP, LANDING_TRIM, COVER_WALL_MIRROR_CLIP } from './parkourClips.js';
import { airBlend, isTakeoff, FALL_GRACE_S, LAND_CLIP_MAX_SPEED } from './jumpPhases.js';

/** Nombres de los clips tal como vienen en los GLB de Meshy. */
export const SOLDIER_CLIPS = Object.freeze({
  idle: 'Idle',
  walk: 'walking_2_inplace',
  run: 'run_fast_3_inplace',
  crouch: 'Cautious_Crouch_Walk_Forward_inplace',
  jump: 'Jump_Run_inplace',
  swim: 'Swim_Idle',
  dead: 'Dead',
  slide: 'slide_light',
  punchLeft: 'Left_Jab_from_Guard',
  punchRight: 'Right_Jab_from_Guard',
  // Derechazo con preparación: el remate de la cadena a puños (shared/melee.js)
  punchHeavy: 'Boxing_Guard_Prep_Straight_Punch',
  aim: 'Rifle_Aim_Turn_Right',
  // Armas (soldier_weapons.anim.glb, generados con Meshy: tools/build_weapon_anims.mjs)
  macheteSlash: 'machete_slash',
  macheteChop: 'machete_chop',
  throwOverhand: 'throw_overhand',
  placeMine: 'place_mine',
  kneelDown: 'kneel_down',
  // Cuerpo a tierra (soldier_weapons.anim.glb): pose tendida con el fusil y arrastrarse
  proneIdle: 'prone_idle',
  proneCrawl: 'prone_crawl',
  // Universal Animation Library de Quaternius (CC0; soldier_ual.anim.glb, tools/build_ual_anims.mjs): brazada de
  // crol y reacciones a un impacto (en el torso, como suma: hitReaction.js)
  swimFwd: 'ual_swim_fwd',
  hitChest: 'ual_hit_chest',
  hitHead: 'ual_hit_head',
  // Paquete de Meshy (soldier_parkour.anim.glb, parkourClips.js; docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md). Opcionales:
  // sin él quedan los de arriba (y la pose procedural de tpVault.js en los saltos)
  sprint: PARKOUR_CLIPS.sprint,
  jumpAir: PARKOUR_CLIPS.jump,
  swimCrawl: PARKOUR_CLIPS.swimCrawl,
  swimTread: PARKOUR_CLIPS.swimTread,
  vaultWall: PARKOUR_CLIPS.vaultWall,
  vaultCar: PARKOUR_CLIPS.vaultCar,
  vaultWindow: PARKOUR_CLIPS.vaultWindow,
  coverLow: PARKOUR_CLIPS.coverLow,
  coverWall: PARKOUR_CLIPS.coverWall,
  coverWallMirror: COVER_WALL_MIRROR_CLIP,
  // Aterrizaje tras una caída (final del salto de Meshy: rodillas que amortiguan)
  land: LANDING_CLIP,
  // Caminar, trotar y esprintar de la Universal Animation Library (soldier_loco.anim.glb, tools/build_ual_anims.mjs
  // --loco). Opcionales: con los tres, el árbol de locomoción usa estos en vez de walk, run y sprint (LOCO_GAITS.ual)
  locoWalk: 'ual_walk',
  locoJog: 'ual_jog',
  locoSprint: 'ual_sprint',
  // Muertes según de dónde viene el tiro (soldier_loco8.anim.glb, paquete de Mixamo; deathNodeFor). Opcionales: sin
  // ellas, el clip dead de siempre. deathLeft no viene en el paquete: es el espejo de deathRight (DERIVED_CLIPS)
  deathFront: 'mx_death_front',
  deathBack: 'mx_death_back',
  deathRight: 'mx_death_right',
  deathLeft: 'mx_death_left',
  deathHeadFront: 'mx_death_head_front',
  deathHeadBack: 'mx_death_head_back',
  deathCrouchHead: 'mx_death_crouch_head'
});

/** Clips que no vienen en ningún .glb: se hacen al cargar a partir de otros (parkourClips.js). */
export const DERIVED_CLIPS = Object.freeze(new Set([SOLDIER_CLIPS.land, SOLDIER_CLIPS.coverWallMirror, SOLDIER_CLIPS.deathLeft]));

/** Velocidades (m/s) a las que los clips de caminar/correr/agachado se ven a ritmo 1:1. */
const WALK_CLIP_SPEED = 1.6;
const RUN_CLIP_SPEED = 5.6;
/** Sprint de Meshy (anim_sprint_fluido, ciclo de 0,567 s): a ritmo 1 a esta velocidad (docs §3.1). */
const SPRINT_CLIP_SPEED = 6.4;
const SPRINT_CLIP_CYCLE = 0.567;
const CROUCH_CLIP_SPEED = 1.4;
/** Duración (s) de un ciclo de caminar y de correr en el GLB: con la velocidad dan la zancada de cada clip. */
const WALK_CLIP_CYCLE = 1.17;
const RUN_CLIP_CYCLE = 0.73;

/** Nodos del grafo de animación (máquina de estados + blend trees de Animouse, ver soldierAnimGraph.js). */
export const SOLDIER_NODES = Object.freeze({
  loco: 'loco',
  crouch: 'crouch',
  jump: 'jump',
  swim: 'swim',
  swimFwd: 'swimFwd',
  slide: 'slide',
  dead: 'dead',
  kneel: 'kneel',
  prone: 'prone',
  idleLook: 'idleLook',
  // Saltos de obstáculos y cobertura baja con clip propio (paquete de Meshy; sin él, el grafo usa jump y crouch)
  vault: 'vault',
  vaultHood: 'vaultHood',
  vaultWindow: 'vaultWindow',
  coverLow: 'coverLow',
  // Cubierto de pie contra una pared (asomarse por la esquina) y aterrizaje tras una caída (paquete de Meshy, opcionales)
  coverWall: 'coverWall',
  coverWallMirror: 'coverWallMirror',
  land: 'land',
  // En el aire tras el despegue: poses del salto de Meshy mezcladas por la velocidad vertical (jumpPhases.js)
  air: 'air',
  // Muertes según de dónde viene el tiro (opcionales; sin su clip, dead). El clip elegido sigue siendo SOLDIER_CLIPS.dead
  // para el resto del avatar: solo cambia el nodo
  deadFront: 'deadFront',
  deadBack: 'deadBack',
  deadRight: 'deadRight',
  deadLeft: 'deadLeft',
  deadHeadFront: 'deadHeadFront',
  deadHeadBack: 'deadHeadBack',
  deadCrouchHead: 'deadCrouchHead'
});

/** Clip de cada nodo de muerte. */
export const DEATH_NODE_CLIP = Object.freeze({
  deadFront: SOLDIER_CLIPS.deathFront,
  deadBack: SOLDIER_CLIPS.deathBack,
  deadRight: SOLDIER_CLIPS.deathRight,
  deadLeft: SOLDIER_CLIPS.deathLeft,
  deadHeadFront: SOLDIER_CLIPS.deathHeadFront,
  deadHeadBack: SOLDIER_CLIPS.deathHeadBack,
  deadCrouchHead: SOLDIER_CLIPS.deathCrouchHead
});

/**
 * Muerte que toca según de dónde vino el golpe: `rel` es el ángulo (rad) hacia el que quedaba el origen del daño respecto
 * de la vista del que muere (0 = delante, positivo = a su izquierda). De frente cae hacia atrás, por la espalda hacia
 * delante y de lado hacia el otro lado; un tiro a la cabeza por delante o por detrás tiene la suya, y agachado y a la
 * cabeza por delante, otra.
 * @param {number} rel @param {boolean} head @param {boolean} crouched
 * @returns {keyof typeof DEATH_NODE_CLIP}
 */
export function deathNodeFor(rel, head, crouched) {
  const a = Math.abs(Math.atan2(Math.sin(rel), Math.cos(rel)));
  const left = Math.sin(rel) > 0;
  if (a <= DEATH_FRONT_RAD) return head ? (crouched ? 'deadCrouchHead' : 'deadHeadFront') : 'deadFront';
  if (a >= Math.PI - DEATH_FRONT_RAD) return head ? 'deadHeadBack' : 'deadBack';
  return left ? 'deadLeft' : 'deadRight';
}
/** Medio ángulo (rad) del sector que cuenta como de frente o por la espalda: 50°. */
export const DEATH_FRONT_RAD = (50 * Math.PI) / 180;
/** Un golpe más viejo que esto (ms) ya no decide la muerte (caída, tormenta o ahogo después de un tiro). */
export const DEATH_HIT_MAX_AGE_MS = 1500;
/**
 * Nadar avanzando: brazada (un ciclo de 1,33 s) a ritmo 1 a la velocidad normal de nado y más rápida al apurar; por
 * debajo de SWIM_FWD_MIN_SPEED (o con SWIM_IDLE) flota de pie con Swim_Idle.
 */
export const SWIM_FWD_CLIP_SPEED = SWIM_CONFIG.swimSpeed;
export const SWIM_FWD_MIN_SPEED = 0.6;
/**
 * Reposo: el clip Idle de Meshy mira y gira el torso de izquierda a derecha sin parar (cabeza ±50°, cadera hasta 40°)
 * y se mezclaba también al arrancar a caminar. De pie y quieto se usa su primer instante como pose tranquila
 * (IDLE_CALM_CLIP, con respiración procedural en el avatar) y el giro completo solo tras IDLE_LOOK_AFTER_S quieto,
 * una vez (dura lo que el clip, IDLE_LOOK_DURATION_S), y vuelve a esperar.
 */
export const IDLE_CALM_CLIP = 'idle_calm';
export const IDLE_LOOK_AFTER_S = 7;
export const IDLE_LOOK_DURATION_S = 4;
/** Cuerpo a tierra: pose quieta (instante 0 de prone_idle) y velocidad (m/s) a la que el arrastre va a ritmo 1:1. */
export const PRONE_HOLD_CLIP = 'prone_hold';
export const PRONE_CRAWL_CLIP_SPEED = 0.375;
export const PRONE_ANCHORS = Object.freeze({ hold: 0, crawl: PRONE_CRAWL_CLIP_SPEED });
/** Ritmo del clip de arrodillarse para que dure lo que el montaje del mortero (1.6 s de clip / 1.1 s de montaje). */
export const KNEEL_CLIP_RATE = 1.6 / 1.1;
/** Pose de agachado quieto: un instante del clip de agachado convertido en clip propio (ancla 0 de su árbol). */
export const CROUCH_HOLD_CLIP = 'crouch_hold';
export const CROUCH_HOLD_AT_S = 0.35;
/** Anclas (m/s) de los árboles 1D: el valor de mezcla es la velocidad horizontal. */
export const LOCO_ANCHORS = Object.freeze({ idle: 0, walk: WALK_CLIP_SPEED, run: RUN_CLIP_SPEED, sprint: SPRINT_CLIP_SPEED });
export const CROUCH_ANCHORS = Object.freeze({ hold: 0, walk: CROUCH_CLIP_SPEED });

/**
 * Zancada de cada juego de clips de locomoción: la velocidad (m/s) a la que cada clip pisa sin patinar y lo que dura su
 * ciclo (s). El grafo (soldierAnimGraph.js) elige el juego según los clips que cargaron y saca de él las anclas y el ritmo.
 * - legacy: caminar y correr de Meshy y su sprint. Sus zancadas son de trote: a 5,5 m/s el pie apoyado patina un 62 %.
 * - ual: caminar, trotar y esprintar de la Universal Animation Library. Velocidades medidas con tools/medir_patinaje.mjs
 *   --pisada en el cuerpo del juego (en la librería: 0,97, 5,36 y 8,25 m/s).
 */
export const LOCO_GAITS = Object.freeze({
  legacy: Object.freeze({
    walk: Object.freeze({ speed: WALK_CLIP_SPEED, cycle: WALK_CLIP_CYCLE }),
    run: Object.freeze({ speed: RUN_CLIP_SPEED, cycle: RUN_CLIP_CYCLE }),
    sprint: Object.freeze({ speed: SPRINT_CLIP_SPEED, cycle: SPRINT_CLIP_CYCLE })
  }),
  ual: Object.freeze({
    walk: Object.freeze({ speed: 0.97, cycle: 1.333 }),
    run: Object.freeze({ speed: 5.36, cycle: 0.933 }),
    sprint: Object.freeze({ speed: 8.25, cycle: 0.667 })
  })
});

/**
 * Locomoción en 8 direcciones (soldier_loco8.anim.glb, paquete «Rifle 8-Way Locomotion Pack» de Mixamo; velocidades en
 * loco8.data.js, generado por tools/build_mixamo_loco.mjs): caminar, correr y esprintar con fusil al frente, atrás, a los
 * lados y en diagonal. Con los 24 clips el grafo mezcla por dirección y velocidad (PolarBlendTree) y las piernas ya no
 * se giran hacia el avance. LOCO8_DIRS: [clave, grados hacia la izquierda desde el frente].
 */
export const LOCO8_DIRS = Object.freeze([['f', 0], ['fl', 45], ['l', 90], ['bl', 135], ['b', 180], ['br', -135], ['r', -90], ['fr', -45]]);
export const LOCO8_GAIT_KEYS = Object.freeze(['walk', 'run', 'sprint']);
export const loco8ClipName = (gait, dir) => `mx_${gait}_${dir}`;
export const hasLoco8 = (clips) => LOCO8_GAIT_KEYS.every((g) => LOCO8_DIRS.every(([d]) => clips.has(loco8ClipName(g, d))));
/**
 * Talla del cuerpo del juego respecto al personaje del paquete: sus clips avanzan esa parte de lo medido en el archivo
 * (clipRetarget.js escala la cadera con la altura de cada cuerpo). Ajustada con tools/medir_patinaje.mjs.
 */
export const LOCO8_SCALE = 0.86;
const loco8Ring = (g) => Object.freeze({ speed: LOCO8_CLIPS[g].f.speed * LOCO8_SCALE, cycle: LOCO8_CLIPS[g].f.cycle });
/**
 * Agachado en 8 direcciones (mismo paquete): un clip de caminar agachado por dirección. El centro de la mezcla es el
 * reposo agachado de siempre (CROUCH_HOLD_CLIP): el del paquete es una rodilla en tierra, 20 cm más bajo, y cambiaría la
 * altura de la cabeza al parar. LOCO8_CROUCH_SPEED: velocidad (m/s) a la que esos clips pisan sin patinar.
 */
export const hasCrouch8 = (clips) => LOCO8_DIRS.every(([d]) => LOCO8_CROUCH_SKIP.has(d) || clips.has(loco8ClipName('crouch', d)));
/** Talla para los clips de agachado (como LOCO8_SCALE; agachado la zancada escala distinto). */
export const LOCO8_CROUCH_SCALE = 0.86;
export const LOCO8_CROUCH_SPEED = (LOCO8_CLIPS.crouch?.f.speed ?? 2.05) * LOCO8_CROUCH_SCALE;
/**
 * Peso del caminar agachado frente al reposo agachado (0..1). Entra del todo en cuanto se anda (0,6 m/s) y la
 * velocidad la da el ritmo (crouch8Rate): mezclados a media velocidad los pies se arrastraban.
 */
export const crouch8Radius = (speed) => Math.max(0, Math.min(1, speed / 0.6));

/**
 * Costuras del paquete (rad): entre frente-izquierda e izquierda, y entre atrás-derecha y derecha, los clips pasan de
 * pisar hacia delante a pisar hacia atrás. Mezclados entre sí los pasos se anulan (medido: el pie patina un 80 %), así
 * que dentro de una costura la dirección se lleva al clip más cercano.
 */
export const LOCO8_SEAMS = Object.freeze([[Math.PI / 4, Math.PI / 2], [(-3 * Math.PI) / 4, -Math.PI / 2]]);
/** Margen (rad) alrededor del centro de una costura en el que se conserva el lado anterior (que no parpadee). */
const SEAM_HOLD = 0.07;

/**
 * Dirección de avance (rad, de -π a π) llevada fuera de las costuras. `prev`: la que devolvió la vez anterior.
 * @param {number} az @param {number} [prev]
 */
export function loco8SnapAzimuth(az, prev = NaN) {
  for (const [a, b] of LOCO8_SEAMS) {
    if (!(az > a && az < b)) continue;
    const mid = (a + b) / 2;
    if (Math.abs(az - mid) < SEAM_HOLD && (prev === a || prev === b)) return prev;
    return az < mid ? a : b;
  }
  return az;
}

/**
 * Clips de agachado que no entran en la mezcla: el de frente-derecha patina un 20 % y la mezcla de frente y derecha, un
 * 5 % (el de frente-izquierda patina más, pero cae junto a una costura y no tiene sustituto).
 */
export const LOCO8_CROUCH_SKIP = Object.freeze(new Set(['fr']));

/** Zancada del paquete (como LOCO_GAITS): las 8 direcciones de cada marcha van a la misma velocidad. */
export const LOCO8_GAIT = Object.freeze({ walk: loco8Ring('walk'), run: loco8Ring('run'), sprint: loco8Ring('sprint') });

/**
 * Anillo de la mezcla polar para una velocidad: 0 quieto, 1 caminar, 2 correr y 3 esprintar; entre medias, la parte que
 * toca de cada uno. Por encima del esprint se queda en 3 (el ritmo hace el resto, gaitRate).
 */
export function loco8Radius(speed, gait = LOCO8_GAIT) {
  if (!(speed > 0)) return 0;
  const rings = [0, gait.walk.speed, gait.run.speed, gait.sprint.speed];
  for (let i = 1; i < rings.length; i++) if (speed <= rings[i]) return i - 1 + (speed - rings[i - 1]) / (rings[i] - rings[i - 1]);
  return 3;
}

/** ¿Están los tres clips de locomoción de la librería? (con ellos el grafo usa LOCO_GAITS.ual). */
export const hasUalLoco = (clips) => clips.has(SOLDIER_CLIPS.locoWalk) && clips.has(SOLDIER_CLIPS.locoJog) && clips.has(SOLDIER_CLIPS.locoSprint);

const NODE_OF_CLIP = Object.freeze({
  [SOLDIER_CLIPS.idle]: SOLDIER_NODES.loco,
  [SOLDIER_CLIPS.walk]: SOLDIER_NODES.loco,
  [SOLDIER_CLIPS.run]: SOLDIER_NODES.loco,
  [SOLDIER_CLIPS.crouch]: SOLDIER_NODES.crouch,
  [SOLDIER_CLIPS.jump]: SOLDIER_NODES.jump,
  [SOLDIER_CLIPS.swim]: SOLDIER_NODES.swim,
  [SOLDIER_CLIPS.swimFwd]: SOLDIER_NODES.swimFwd,
  [SOLDIER_CLIPS.slide]: SOLDIER_NODES.slide,
  [SOLDIER_CLIPS.dead]: SOLDIER_NODES.dead
});
const BLEND_OF_CLIP = Object.freeze({ [SOLDIER_CLIPS.walk]: WALK_CLIP_SPEED, [SOLDIER_CLIPS.run]: RUN_CLIP_SPEED, [SOLDIER_CLIPS.crouch]: CROUCH_CLIP_SPEED });

/**
 * Ritmo del árbol de locomoción para que los pies no patinen. Entre caminar y correr los dos clips van en fase
 * (SyncGroup) con un ciclo y una zancada que son la mezcla de ambos; el ritmo es velocidad / (zancada / ciclo).
 */
export function locomotionRate(speed, walkCycle = WALK_CLIP_CYCLE, runCycle = RUN_CLIP_CYCLE, sprintCycle = SPRINT_CLIP_CYCLE) {
  return gaitRate(
    { walk: { speed: WALK_CLIP_SPEED, cycle: walkCycle }, run: { speed: RUN_CLIP_SPEED, cycle: runCycle }, sprint: { speed: SPRINT_CLIP_SPEED, cycle: sprintCycle } },
    speed
  );
}

/**
 * Lo mismo para un juego de clips (LOCO_GAITS): ritmo del árbol a esa velocidad.
 * @param {{ walk: { speed: number, cycle: number }, run: { speed: number, cycle: number }, sprint: { speed: number, cycle: number } }} gait
 * @param {number} speed
 */
export function gaitRate(gait, speed) {
  const { walk, run, sprint } = gait;
  if (!(speed > 0.05)) return 1;
  if (speed <= walk.speed) return clampRate(speed / walk.speed);
  // Entre correr y esprintar, igual que entre caminar y correr
  if (speed >= sprint.speed) return clampRate(speed / sprint.speed);
  const [a, b] = speed >= run.speed ? [run, sprint] : [walk, run];
  const t = (speed - a.speed) / (b.speed - a.speed);
  const cycle = (1 - t) * a.cycle + t * b.cycle;
  const stride = (1 - t) * a.speed * a.cycle + t * b.speed * b.cycle;
  return clampRate((speed * cycle) / stride);
}

/**
 * Metros que avanza un ciclo de paso (dos pasos) a esa velocidad, con la misma mezcla de clips que el árbol de locomoción:
 * con ella el balanceo del arma (soldierAvatar.js stepCarry) va al ritmo real de los pies, también al esprintar (3,63 m por
 * ciclo, no los 4,1 m de correr).
 */
export function gaitStride(speed, walkCycle = WALK_CLIP_CYCLE, runCycle = RUN_CLIP_CYCLE, sprintCycle = SPRINT_CLIP_CYCLE) {
  return gaitStrideOf(
    { walk: { speed: WALK_CLIP_SPEED, cycle: walkCycle }, run: { speed: RUN_CLIP_SPEED, cycle: runCycle }, sprint: { speed: SPRINT_CLIP_SPEED, cycle: sprintCycle } },
    speed
  );
}

/** Lo mismo para un juego de clips (LOCO_GAITS). */
export function gaitStrideOf(gait, speed) {
  const walk = gait.walk.speed * gait.walk.cycle;
  const run = gait.run.speed * gait.run.cycle;
  const sprint = gait.sprint.speed * gait.sprint.cycle;
  if (!(speed > gait.walk.speed)) return walk;
  if (speed >= gait.sprint.speed) return sprint;
  if (speed >= gait.run.speed) return run + ((speed - gait.run.speed) / (gait.sprint.speed - gait.run.speed)) * (sprint - run);
  return walk + ((speed - gait.walk.speed) / (gait.run.speed - gait.walk.speed)) * (run - walk);
}

/** Lo que dura el aterrizaje en el juego (s) si no se dice otra cosa (jumpPhases.js lo alarga en las caídas fuertes). */
export const LANDING_SECONDS = 0.34;
const landingRate = (seconds) => (LANDING_TRIM[1] - LANDING_TRIM[0]) / (seconds > 0 ? seconds : LANDING_SECONDS);

function set(out, clip, timeScale = 1, loop = true, holdAt = -1, aim = 0) {
  out.node = NODE_OF_CLIP[clip] ?? SOLDIER_NODES.loco;
  out.blend = BLEND_OF_CLIP[clip] ?? 0;
  out.rate = timeScale;
  out.sit = false;
  out.skydive = false;
  out.parachute = false;
  out.rampDive = false;
  out.deployed = false;
  out.clip = clip;
  out.timeScale = timeScale;
  out.loop = loop;
  out.holdAt = holdAt;
  out.aim = aim;
  return out;
}

const clampRate = (v) => Math.max(0.55, Math.min(1.6, v));

/** Cada modo de salto: nodo del grafo, clip y duración del salto en la simulación (s). */
const VAULT_NODE = Object.freeze({
  [MOVE_MODE.VAULT]: Object.freeze({ node: SOLDIER_NODES.vault, clip: SOLDIER_CLIPS.vaultWall, duration: VAULT_DURATION.vault }),
  // Reja alta o contenedor (hasta 2,75 m): las piernas del salto de Meshy, recogidas, y encima la trepada de tpVault.js (las
  // dos manos al borde de arriba, una pierna por encima). El clip de la baranda (1,3 m) parecía flotar pared arriba
  [MOVE_MODE.VAULT_CLIMB]: Object.freeze({ node: SOLDIER_NODES.jump, clip: SOLDIER_CLIPS.jumpAir, duration: VAULT_DURATION.climb }),
  [MOVE_MODE.VAULT_HOOD]: Object.freeze({ node: SOLDIER_NODES.vaultHood, clip: SOLDIER_CLIPS.vaultCar, duration: VAULT_DURATION.hood }),
  [MOVE_MODE.VAULT_WINDOW]: Object.freeze({ node: SOLDIER_NODES.vaultWindow, clip: SOLDIER_CLIPS.vaultWindow, duration: VAULT_DURATION.window })
});
/**
 * Agachado andando: la velocidad del juego (MOVEMENT_CONFIG.crouchSpeed 3.4 m/s, hasta ~3.6 con el subfusil) pide el clip
 * (1.4 m/s a ritmo 1) a ~2.5×; con el tope de 1.6 los pies patinaban un tercio. Hasta CROUCH_RATE_MAX, a la velocidad real.
 */
export const CROUCH_RATE_MAX = 2.6;
const clampCrouchRate = (v) => Math.max(0.55, Math.min(CROUCH_RATE_MAX, v));
/** Ritmo del agachado en 8 direcciones a esa velocidad (el juego va agachado a 3,4 m/s: casi el doble que los clips). */
export const crouch8Rate = (speed) => (speed > 0.05 ? clampCrouchRate(speed / LOCO8_CROUCH_SPEED) : 1);

/** Locomoción en suelo: un solo nodo (idle-caminar-correr) mezclado por la velocidad real, no por el modo. */
function loco(out, clip, timeScale, speed, aim) {
  set(out, clip, timeScale, true, -1, aim);
  out.blend = speed;
  out.rate = locomotionRate(speed);
  return out;
}

/**
 * Rellena `out` (sin asignar memoria) con { clip, timeScale, loop, holdAt, aim } y, para el grafo de animación,
 * { node, blend, rate }: nodo de la máquina de estados, valor del blend tree (m/s) y ritmo del nodo.
 * - holdAt >= 0: pose congelada en ese segundo del clip (sentado, caída libre, agachado quieto).
 * - aim: 0..1 peso de la pose de apuntado en la parte superior (con arma de fuego).
 * - sit: sentado en la bodega del avión (el avatar dobla las piernas de forma procedural).
 * - skydive / parachute: pose procedural de planeo o de manos en las bandas del paracaídas.
 * - deployed: arrodillado junto a un arma emplazada (mortero, tatuco).
 * Salto (jumpPhases.js): airT = s en el aire, vy = velocidad vertical (m/s), landSeconds = lo que dura el clip de amortiguar.
 */
export function pickSoldierClip(out, state, moveMode, { isSliding = false, isCrouching = false, horizSpeed = null, armed = false, idleLook = false, coverLow = false, coverWall = false, coverWallMirror = false, landing = false, airT = 0, vy = 0, landSeconds = 0, deathNode = null } = {}) {
  const speed = horizSpeed ?? 0;
  const aim = armed ? 1 : 0;

  if (state === PLAYER_STATE.DEAD) {
    set(out, SOLDIER_CLIPS.dead, 1, false);
    // (muerte según el tiro: mismo clip para el resto del avatar, otro nodo del grafo)
    if (deathNode) out.node = deathNode;
    return out;
  }
  if (state === PLAYER_STATE.PLANE) {
    if (moveMode === MOVE_MODE.WALK_CABIN) return set(out, SOLDIER_CLIPS.walk, 1.1);
    if (moveMode === MOVE_MODE.RAMP_JUMP) {
      set(out, SOLDIER_CLIPS.jump, 1.2, false);
      out.rampDive = true;
      return out;
    }
    if (moveMode === MOVE_MODE.STAND) return set(out, SOLDIER_CLIPS.idle);
    set(out, SOLDIER_CLIPS.idle); // sentado en la bodega: idle arriba + piernas dobladas por pose procedural
    out.sit = true;
    return out;
  }
  // En un vehículo: sentado como en la bodega (idle arriba + piernas dobladas)
  if (state === PLAYER_STATE.VEHICLE || moveMode === MOVE_MODE.VEHICLE || moveMode === MOVE_MODE.SEATED) {
    set(out, SOLDIER_CLIPS.idle, 0, true, 0);
    out.sit = true;
    return out;
  }
  // Caída libre y paracaídas: clip base congelado (cero balanceo flojo del idle) + pose aerodinámica rígida de
  // dos estados (planeo horizontal belly-to-earth <-> picada vertical head-first) o colgado firme del arnés
  if (state === PLAYER_STATE.SKYDIVING) {
    set(out, SOLDIER_CLIPS.idle, 0, true, 0);
    out.skydive = true;
    return out;
  }
  if (state === PLAYER_STATE.PARACHUTING) {
    set(out, SOLDIER_CLIPS.idle, 0, true, 0);
    out.parachute = true;
    return out;
  }
  if (state === PLAYER_STATE.SWIMMING || moveMode === MOVE_MODE.SWIM || moveMode === MOVE_MODE.SWIM_FAST || moveMode === MOVE_MODE.SWIM_IDLE || moveMode === MOVE_MODE.SWIMMING) {
    if (moveMode !== MOVE_MODE.SWIM_IDLE && speed >= SWIM_FWD_MIN_SPEED) {
      return set(out, SOLDIER_CLIPS.swimFwd, Math.max(0.6, Math.min(1.8, speed / SWIM_FWD_CLIP_SPEED)));
    }
    return set(out, SOLDIER_CLIPS.swim, moveMode === MOVE_MODE.SWIM_FAST ? 1.5 : 1);
  }

  if (isSliding || moveMode === MOVE_MODE.SLIDE) return set(out, SOLDIER_CLIPS.slide, 1, false);
  // Saltos de obstáculos: su clip (muro/reja, capó, ventana) al ritmo que hace durar el tramo lo que dura el salto en la
  // simulación; sin arma en guardia (las manos van al borde)
  const vault = VAULT_NODE[moveMode];
  if (vault) {
    set(out, vault.clip, PARKOUR_CLIP_DURATION[vault.clip] / vault.duration, false, -1, 0);
    out.node = vault.node;
    out.rate = out.timeScale;
    return out;
  }
  // Salto: despegue unas décimas y luego el aire, con la pose que pide la velocidad vertical. Al bajar un escalón (FALL de
  // un instante) sigue la marcha
  if (moveMode === MOVE_MODE.JUMP || (moveMode === MOVE_MODE.FALL && airT >= FALL_GRACE_S)) {
    set(out, SOLDIER_CLIPS.jump, 1, false, -1, aim * 0.5);
    if (!isTakeoff(moveMode, airT, MOVE_MODE.JUMP)) {
      out.node = SOLDIER_NODES.air;
      out.blend = airBlend(vy);
    }
    return out;
  }
  // Recién en el suelo tras una caída fuerte: las rodillas amortiguan (de pie o andando despacio; corriendo, agachado o
  // tumbado, no: ahí el avatar solo baja la cadera)
  if (landing && (moveMode === MOVE_MODE.IDLE || moveMode === MOVE_MODE.STAND || moveMode === MOVE_MODE.WALK) && speed < LAND_CLIP_MAX_SPEED) {
    const rate = landingRate(landSeconds);
    set(out, SOLDIER_CLIPS.land, rate, false, -1, aim * 0.5);
    out.node = SOLDIER_NODES.land;
    out.rate = rate;
    return out;
  }
  // Cuerpo a tierra: árbol propio (pose tendida <-> arrastrarse); sin pose de apuntado de pie encima.
  // La plancha (DIVE) es la misma pose tendida, en el aire, hasta caer al suelo
  if (moveMode === MOVE_MODE.PRONE_CRAWL || moveMode === MOVE_MODE.PRONE_IDLE || moveMode === MOVE_MODE.DIVE) {
    const crawling = moveMode === MOVE_MODE.PRONE_CRAWL && speed > 0.1;
    set(out, crawling ? SOLDIER_CLIPS.proneCrawl : SOLDIER_CLIPS.proneIdle, 1, true, crawling ? -1 : 0, 0);
    out.node = SOLDIER_NODES.prone;
    out.blend = crawling ? speed : 0;
    // El clip avanza 0.375 m por ciclo: a la velocidad del juego (~1.15 m/s) va rápido; se acota para no agitarse
    out.rate = crawling ? Math.max(0.8, Math.min(2.4, speed / PRONE_CRAWL_CLIP_SPEED)) : 1;
    out.timeScale = out.rate;
    return out;
  }
  if (moveMode === MOVE_MODE.CROUCH_WALK) {
    set(out, SOLDIER_CLIPS.crouch, clampCrouchRate(speed / CROUCH_CLIP_SPEED), true, -1, aim);
    out.blend = speed;
    return out;
  }
  // Arrodillado junto al mortero emplazado: clip de arrodillarse (queda en su último fotograma, rodilla en tierra) y
  // manos en el tubo por IK (soldierAvatar.js); sin pose de apuntado
  if (moveMode === MOVE_MODE.DEPLOYED) {
    set(out, SOLDIER_CLIPS.kneelDown, KNEEL_CLIP_RATE, false, -1, 0);
    out.node = SOLDIER_NODES.kneel;
    out.deployed = true;
    return out;
  }
  // Modo Equipos, reviviendo a un aliado: el mismo clip de arrodillarse (rodilla en tierra junto al cuerpo), sin arma
  // emplazada ni pose de apuntado; el botiquín en la mano lo pone el avatar (isHealing)
  if (moveMode === MOVE_MODE.REVIVING) {
    set(out, SOLDIER_CLIPS.kneelDown, KNEEL_CLIP_RATE, false, -1, 0);
    out.node = SOLDIER_NODES.kneel;
    return out;
  }
  // Cubierto tras un obstáculo bajo sin asomarse: agachado pegado a él, con micro-vigilancia (anim_cubrirse_bajo)
  // Cubierto de pie contra una pared, quieto: el clip de Meshy (vigila y se asoma por la esquina). El clip se asoma a su
  // izquierda; con la esquina a la derecha del cuerpo, su copia en espejo
  if (coverWall && speed < 0.5) {
    set(out, coverWallMirror ? SOLDIER_CLIPS.coverWallMirror : SOLDIER_CLIPS.coverWall, 1, true, -1, aim);
    out.node = coverWallMirror ? SOLDIER_NODES.coverWallMirror : SOLDIER_NODES.coverWall;
    return out;
  }
  if (coverLow && speed < 0.5) {
    set(out, SOLDIER_CLIPS.coverLow, 1, true, -1, aim);
    out.node = SOLDIER_NODES.coverLow;
    return out;
  }
  if (moveMode === MOVE_MODE.CROUCH_IDLE || (isCrouching && speed < 0.2)) {
    set(out, SOLDIER_CLIPS.crouch, 0, true, CROUCH_HOLD_AT_S, aim);
    out.blend = 0;
    out.rate = 1;
    return out;
  }
  if (moveMode === MOVE_MODE.SPRINT) return loco(out, SOLDIER_CLIPS.run, clampRate(speed / RUN_CLIP_SPEED), speed, 0);
  if (moveMode === MOVE_MODE.WALK) return loco(out, SOLDIER_CLIPS.walk, clampRate(speed / WALK_CLIP_SPEED), speed, aim);
  loco(out, SOLDIER_CLIPS.idle, 1, speed, aim);
  // Quieto un buen rato: una pasada del clip completo (mirar alrededor)
  if (idleLook && speed < 0.15) out.node = SOLDIER_NODES.idleLook;
  return out;
}
