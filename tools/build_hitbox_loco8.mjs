// tools/build_hitbox_loco8.mjs
// Zonas de impacto del tronco, la cabeza y los brazos para la locomoción en 8 direcciones -> shared/hitboxLoco8.data.js.
//
// Los clips del paquete de Mixamo (soldier_loco8.anim.glb) inclinan y giran el tronco distinto según hacia dónde se avanza:
// corriendo de frente la cabeza va 13 cm más baja y 13 cm más adelante que de lado. Las cápsulas de shared/hitbox.js son
// fijas por postura, así que aquí se saca una versión por dirección: cada cápsula del tronco de la postura de pie se pega
// al hueso que le toca (en el soldado quieto, que es donde se midieron) y se lleva con ese hueso a cada dirección, de pie
// (5,5 m/s) y agachado (3,4 m/s), promediando un ciclo. Las piernas no se tocan: siguen las de las posturas walk y crouchWalk.
//
// Uso: node tools/build_hitbox_loco8.mjs [--solo-medir]
//   Vuelve a correrlo si cambian los clips de locomoción (tools/build_mixamo_loco.mjs) o las cápsulas de pie de hitbox.js.
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { loadAvatars } from './lib/avatarNode.mjs';

/** Hueso que lleva cada cápsula del tronco de la postura de pie (HITBOX_POSES.stand, en su orden). */
const CAPSULE_BONE = ['Head', 'Spine', 'Spine', 'Spine02', 'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm'];
/** Direcciones: clave -> grados hacia la izquierda desde el frente (las de soldierClips.js LOCO8_DIRS). */
const DIRS = [['f', 0], ['fl', 45], ['l', 90], ['bl', 135], ['b', 180], ['br', -135], ['r', -90], ['fr', -45]];
const DT = 1 / 60;

const create = await loadAvatars({ weapons: true });
const { PLAYER_STATE, MOVE_MODE, MOVEMENT_CONFIG } = await import('../shared/config.js');
const { HITBOX_POSES } = await import('../shared/hitbox.js');
const TORSO = HITBOX_POSES.stand.slice(0, CAPSULE_BONE.length);

const avatar = create('T', 0, false, null, 'base');
const root = avatar.root;
const bones = {};
root.traverse((o) => { if (o.isBone && CAPSULE_BONE.includes(o.name)) bones[o.name] ??= o; });
for (const b of CAPSULE_BONE) if (!bones[b]) throw new Error(`falta el hueso ${b}`);

const _inv = new THREE.Matrix4();
/** Matriz de cada hueso en el marco del cuerpo (+Y arriba, +Z al frente, +X su izquierda). */
function boneFrames() {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  return Object.fromEntries(Object.entries(bones).map(([n, b]) => [n, new THREE.Matrix4().multiplyMatrices(_inv, b.matrixWorld)]));
}
const step = (mode, speed, crouch, deg, i) => {
  const r = (deg * Math.PI) / 180;
  root.position.x += Math.sin(r) * speed * DT;
  root.position.z += Math.cos(r) * speed * DT;
  avatar.animate(i * 0.2, PLAYER_STATE.GROUND, 'assault_rifle', -0.05, mode, DT, false, crouch, false, speed, -1, null);
};

// 1. Pegado: en el soldado quieto, los extremos de cada cápsula en el marco de su hueso
for (let i = 0; i < 150; i++) step(MOVE_MODE.IDLE, 0, false, 0, i);
const bind = boneFrames();
const local = TORSO.map((c, k) => {
  const inv = bind[CAPSULE_BONE[k]].clone().invert();
  return { zone: c[0], a: new THREE.Vector3(c[1], c[2], c[3]).applyMatrix4(inv), b: new THREE.Vector3(c[4], c[5], c[6]).applyMatrix4(inv), r: c[7] };
});

/** Cápsulas del tronco promediadas en un ciclo de esa marcha y dirección. */
function capsulesFor(mode, speed, crouch, deg) {
  const sum = local.map(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3() }));
  let n = 0;
  const p = new THREE.Vector3();
  for (let i = 0; i < 200; i++) {
    step(mode, speed, crouch, deg, i);
    if (i < 80) continue;
    const f = boneFrames();
    local.forEach((c, k) => {
      sum[k].a.add(p.copy(c.a).applyMatrix4(f[CAPSULE_BONE[k]]));
      sum[k].b.add(p.copy(c.b).applyMatrix4(f[CAPSULE_BONE[k]]));
    });
    n++;
  }
  const r2 = (v) => +(v / n).toFixed(2);
  return local.map((c, k) => [c.zone, r2(sum[k].a.x), r2(sum[k].a.y), r2(sum[k].a.z), r2(sum[k].b.x), r2(sum[k].b.y), r2(sum[k].b.z), c.r]);
}

const data = { walk: {}, crouch: {} };
for (const [key, deg] of DIRS) {
  data.walk[key] = capsulesFor(MOVE_MODE.WALK, MOVEMENT_CONFIG.walkSpeed, false, deg);
  data.crouch[key] = capsulesFor(MOVE_MODE.CROUCH_WALK, MOVEMENT_CONFIG.crouchSpeed, true, deg);
  const h = (c) => `cabeza ${c[0].slice(1, 4).join(',')} -> ${c[0].slice(4, 7).join(',')}`;
  console.log(key.padEnd(3), 'de pie:', h(data.walk[key]), '| agachado:', h(data.crouch[key]));
}
if (process.argv.includes('--solo-medir')) process.exit(0);

const fmt = (caps) => caps.map((c) => `      ${JSON.stringify(c).replace(/"/g, "'").replace(/,/g, ', ')}`).join(',\n');
const block = (set) => Object.entries(set).map(([k, caps]) => `    ${k}: [\n${fmt(caps)}\n    ]`).join(',\n');
const out = path.resolve('shared/hitboxLoco8.data.js');
fs.writeFileSync(
  out,
  [
    '// shared/hitboxLoco8.data.js',
    '// GENERADO por tools/build_hitbox_loco8.mjs. No editar a mano.',
    '// Cápsulas [zona, x1, y1, z1, x2, y2, z2, radio] de la cabeza, el tronco y los brazos al caminar de pie (walk) y agachado',
    '// (crouch) en cada dirección de avance respecto de la vista: f frente, l izquierda, b atrás, r derecha y sus diagonales.',
    '// Medidas sobre el soldado con los clips de soldier_loco8.anim.glb, en el marco del cuerpo (+Y arriba, +Z al frente, +X su',
    '// izquierda). shared/hitbox.js les añade las piernas.',
    '// @ts-check',
    '',
    '/** @type {Readonly<Record<"walk" | "crouch", Record<string, any[][]>>>} */',
    'export const HITBOX_LOCO8 = Object.freeze({',
    `  walk: {\n${block(data.walk)}\n  },`,
    `  crouch: {\n${block(data.crouch)}\n  }`,
    '});',
    ''
  ].join('\n')
);
console.log('->', out);
process.exit(0);
