// client/js/player/zombieBeast.js
// Zombis de cuatro patas del Modo Zombie (ZOMBIE_BEASTS de shared/zombieMode.js). El servidor los mueve como a cualquier
// zombi y el cliente les crea el avatar del soldado como a todos (red, interpolación, muerte y limpieza siguen igual),
// pero aquí ese cuerpo se manda a una capa que nadie dibuja y se le cuelga al mismo `root` el modelo con esqueleto de
// cuadrúpedo (client/assets/models/zombies/<id>_rig.glb, clave = id del cuerpo en cocoraAssets.js), animado con sus
// propios clips según lo que hace: quieto, andar, correr (también cayendo o trepando) y caer muerto.
// La biblioteca de cuadrúpedos de Meshy no trae mordida (sus ataques levantan al animal sobre las patas traseras), así
// que la dentellada va por código encima del clip que esté sonando: el cuerpo se lanza hacia delante y se agacha, y el
// cuello levanta las fauces hacia la presa de pie, con los giros propios de cada bestia (applyBite, después del
// mezclador, que escribe los huesos cada paso).
// Lo llama updateZombieAvatars (main.js) en cada fotograma, después de animar a los demás.
import * as THREE from 'three';
import { MOVE_MODE } from '/shared/config.js';
import { createCocoraModel } from '../world/cocoraAssets.js';

/** La capa escondida de killcam.js y spectator.js: la cámara no la dibuja ni la pasada de sombras. */
const HIDDEN_LAYER = 5;
/** La dentellada tras el aviso `zombie_attack`: cuánto dura (ms) y en qué parte de ella las fauces llegan a la presa. */
const BITE_MS = 520;
const BITE_PEAK = 0.35;
/** Cuánto se lanza el cuerpo hacia la presa (m) y cuánto se agacha (m) en el pico de la dentellada. */
const BITE_LUNGE_M = 0.4;
const BITE_DIP_M = 0.1;
/**
 * Giros (rad) de los huesos del cuello en el pico de la dentellada, por cuerpo (ZOMBIE_BEASTS): positivo baja el hueso
 * hacia el suelo y negativo lo levanta, con el signo ya resuelto por findBiteBones. La embestida la pone el cuerpo
 * (BITE_LUNGE_M), no la cabeza: lo que hace el cuello es levantar las fauces hasta una presa de pie (su tronco queda entre
 * 0,8 y 1,3 m de alto), sin hundirlas bajo el pecho. Cada clip de reposo trae el cuello a su manera, así que cada bestia
 * levanta lo que le falta: el perro ya mira al frente y solo estira el cuello; el acechador y la criatura llevan la cara
 * colgando hacia el suelo (en la criatura esa cara está pesada sobre todo a `neck_02`, que por eso también se levanta).
 * Medido en el visor (client/visor/zombis.html) con el clip de reposo; con otro cuerpo se usa `default`.
 * @type {Readonly<Record<string, ReadonlyArray<readonly [string, number]>>>}
 */
const BITE_POSES = Object.freeze({
  zombi_grimfang: Object.freeze([['chest', 0.08], ['neck1', -0.2], ['neck2', -0.2], ['head', -0.05]]),
  zombi_acechador: Object.freeze([['chest', 0.1], ['neck1', -0.4], ['neck2', -0.55], ['head', -0.25]]),
  zombi_criatura: Object.freeze([['chest', 0.1], ['neck1', -0.7], ['neck_02', -0.7], ['neck2', -0.6], ['head', -0.6]]),
  default: Object.freeze([['chest', 0.1], ['neck1', -0.2], ['neck2', -0.2], ['head', 0]])
});
/** Cuánto se gira el primer hueso de la tabla del que cuelga la cabeza para medir hacia dónde baja (rad). */
const BITE_PROBE = 0.3;
/** Fundido entre clips (s). */
const FADE_S = 0.15;
/** A más de esta distancia (m) el mezclador se actualiza cada 4 fotogramas (como animLod.js, pero sin esqueleto propio). */
const FAR_M = 45;

/**
 * Pone al día la bestia de un zombi: la cuelga del avatar si aún no está (o si el avatar se rehizo) y elige su clip.
 * @param {any} entry entrada de net.remotePlayers (avatar, moveMode, alive, hp, zombieAttackAt, avatarInfo.character)
 * @param {number} nowMs performance.now()
 * @param {number} distance metros hasta la cámara
 * @returns {boolean} false si el avatar aún no existe
 */
export function updateZombieBeast(entry, nowMs, distance = 0) {
  const root = entry.avatar?.root;
  if (!root) return false;
  let b = root.userData.zombieBeast;
  if (!b) {
    const model = createCocoraModel(entry.avatarInfo?.character);
    if (!model) return true; // el modelo aún no cargó (main.js lo pide al empezar el modo): mientras, el soldado
    root.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) o.layers.set(HIDDEN_LAYER);
    });
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.frustumCulled = false; // los huesos sacan la malla de su caja
    });
    root.add(model);
    const mixer = new THREE.AnimationMixer(model);
    const actions = {};
    for (const clip of model.userData.clips || []) actions[clip.name] = mixer.clipAction(clip);
    if (actions.dead) {
      actions.dead.setLoop(THREE.LoopOnce, 1);
      actions.dead.clampWhenFinished = true;
    }
    b = {
      model,
      mixer,
      actions,
      biteBones: findBiteBones(model, BITE_POSES[entry.avatarInfo?.character] || BITE_POSES.default),
      rest: model.position.clone(),
      current: null,
      lastMs: nowMs,
      frames: 0,
    };
    root.userData.zombieBeast = b;
  }
  b.frames++;
  if (distance > FAR_M && b.frames % 4 !== 0) return true;
  const dt = Math.min(0.1, (nowMs - b.lastMs) / 1000);
  b.lastMs = nowMs;
  const alive = entry.alive !== false && (entry.hp ?? 1) > 0;
  let name;
  if (!alive) {
    name = 'dead';
  } else {
    const m = entry.moveMode;
    const running = m === MOVE_MODE.SPRINT || m === MOVE_MODE.FALL || m === MOVE_MODE.VAULT_CLIMB;
    name = running ? 'run' : m === MOVE_MODE.WALK ? 'walk' : 'idle';
  }
  play(b, name);
  b.mixer.update(dt);
  applyBite(b, alive && entry.zombieAttackAt ? nowMs - entry.zombieAttackAt : -1);
  return true;
}

/**
 * Los huesos de la dentellada, cada uno con su giro en el pico y con el signo que baja la cabeza: el eje local de los
 * huesos de Meshy no es el mismo en todos los modelos, así que se prueba girando el pecho y mirando si la cabeza baja.
 * @param {ReadonlyArray<readonly [string, number]>} pose fila de BITE_POSES: nombre del hueso y giro (rad, positivo baja)
 * @returns {Array<[THREE.Bone, number]>}
 */
function findBiteBones(model, pose) {
  const bones = [];
  let head = null;
  model.traverse((o) => {
    if (!o.isBone) return;
    if (o.name === 'head') head = o;
    const spec = pose.find(([name]) => name === o.name);
    if (spec) bones.push([o, spec[1]]);
  });
  // Se sondea con el primer hueso de la tabla del que cuelga la cabeza (en la criatura el pecho no: es hermano del cuello)
  const probe = bones.find(([bone]) => bone !== head && isAncestor(bone, head))?.[0];
  if (!head || !probe) return bones;
  model.updateMatrixWorld(true);
  const before = head.getWorldPosition(new THREE.Vector3()).y;
  probe.rotateX(BITE_PROBE);
  probe.updateMatrixWorld(true);
  const after = head.getWorldPosition(new THREE.Vector3()).y;
  probe.rotateX(-BITE_PROBE);
  if (after > before) for (const spec of bones) spec[1] = -spec[1];
  return bones;
}

/** Si `node` cuelga de `ancestor` (sin contar el propio nodo). */
function isAncestor(ancestor, node) {
  for (let o = node?.parent; o; o = o.parent) if (o === ancestor) return true;
  return false;
}

/**
 * La dentellada encima del clip: el cuerpo se lanza hacia la presa y se agacha, y el cuello levanta las fauces hacia ella
 * de golpe (BITE_POSES) y vuelve. Va después del mezclador, que escribe las rotaciones de los huesos en cada paso, así
 * que no se acumula; el modelo mira a +Z del avatar, que el servidor apunta a la presa al atacar.
 * @param {number} sinceMs ms desde el aviso de ataque; fuera de [0, BITE_MS) deja el cuerpo en su sitio
 */
function applyBite(b, sinceMs) {
  const t = sinceMs / BITE_MS;
  const s = t < 0 || t >= 1 ? 0 : t < BITE_PEAK ? t / BITE_PEAK : 1 - (t - BITE_PEAK) / (1 - BITE_PEAK);
  b.model.position.set(b.rest.x, b.rest.y - BITE_DIP_M * s, b.rest.z + BITE_LUNGE_M * s);
  if (s <= 0) return;
  for (const [bone, amount] of b.biteBones) bone.rotateX(amount * s);
}

/** Cambia de clip con fundido; la muerte se queda en su último cuadro. */
function play(b, name) {
  const action = b.actions[name] || b.actions.run || b.actions.walk;
  if (!action || action === b.current) return;
  if (b.current) b.current.fadeOut(FADE_S);
  action.reset().fadeIn(FADE_S).play();
  b.current = action;
}
