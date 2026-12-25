// tools/medir_patinaje.mjs
// Cuánto patinan los pies del avatar de tercera persona al moverse en cada dirección (docs/AUDITORIA_NIVEL_FORTNITE.md,
// etapa 1). Mueve el avatar de verdad (soldierAvatar.js en Node, tools/lib/avatarNode.mjs) a velocidad constante en 8
// direcciones respecto de hacia donde mira y mide la velocidad horizontal de cada pie mientras está apoyado: un pie
// apoyado debería estar quieto en el mundo, así que todo lo que se mueva es patinaje. Se sigue la punta del pie
// (LeftToeBase): al esprintar se pisa con ella y el tobillo no llega a su punto más bajo durante el apoyo.
//
// Uso: node tools/medir_patinaje.mjs [--id base] [--velocidades 2.5,5.5] [--agachado] [--json] [--sin-loco8] [--sin-loco]
//   --agachado: caminando agachado (por defecto a 3,4 m/s, la velocidad del juego).
//   --sin-loco8: sin soldier_loco8.anim.glb (la locomoción en 8 direcciones); --sin-loco: además sin soldier_loco.anim.glb
//   (quedan los clips de antes). Para comparar.
import * as THREE from 'three';
import { fileOverrides, loadAvatars } from './lib/avatarNode.mjs';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const ID = arg('id', null);
const CROUCH = process.argv.includes('--agachado');
const SPEEDS = String(arg('velocidades', CROUCH ? '3.4' : '2.5,5.5')).split(',').map(Number).filter((v) => v > 0);
const JSON_OUT = process.argv.includes('--json');

/** Direcciones de avance respecto de la vista: grados hacia la izquierda desde el frente. */
export const DIRECTIONS = Object.freeze([
  ['frente', 0], ['frente-izq', 45], ['izquierda', 90], ['atrás-izq', 135],
  ['atrás', 180], ['atrás-der', -135], ['derecha', -90], ['frente-der', -45]
]);

const DT = 1 / 60;
const WARM_S = 1.5;
const MEASURE_S = 3;
/** Un pie cuenta como apoyado mientras su punta está a menos de esto (m) de su punto más bajo del ciclo. */
const PLANTED_M = 0.025;

/**
 * Patinaje de una serie de posiciones de la punta del pie tomadas cada `dt` s: velocidad horizontal media (m/s) mientras el pie
 * está apoyado, y qué parte del tiempo lo está.
 * @param {Array<{ x: number, y: number, z: number }>} samples
 * @param {number} dt
 * @param {number} [plantedM]
 */
export function footSlide(samples, dt, plantedM = PLANTED_M) {
  let minY = Infinity;
  for (const s of samples) minY = Math.min(minY, s.y);
  let dist = 0;
  let frames = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if (a.y - minY > plantedM || b.y - minY > plantedM) continue;
    dist += Math.hypot(b.x - a.x, b.z - a.z);
    frames++;
  }
  return { slide: frames ? dist / (frames * dt) : 0, planted: frames / Math.max(1, samples.length - 1) };
}

/**
 * Mide el patinaje del personaje `id` a cada velocidad y dirección.
 * @param {{ id?: string | null, speeds?: number[], directions?: ReadonlyArray<readonly [string, number]>, crouch?: boolean }} [opts]
 * @returns {Promise<{ id: string, rows: Array<{ speed: number, dir: string, slide: number, pct: number, planted: number }> }>}
 */
export async function measureSlide({ id: wanted = null, speeds = SPEEDS, directions = DIRECTIONS, crouch = false } = {}) {
  const create = await loadAvatars({ weapons: true });
  const { PLAYER_STATE, MOVE_MODE } = await import('../shared/config.js');
  const { CHARACTER_VARIANTS } = await import('../client/js/player/characterModels.js');
  const id = wanted ?? CHARACTER_VARIANTS[0].id;
  const avatar = create('T', 0, false, null, id);
  const root = avatar.root;
  const feet = ['LeftToeBase', 'RightToeBase'].map((n) => {
    let bone = null;
    root.traverse((o) => { if (!bone && o.isBone && o.name.replace(/^mixamorig:?/, '') === n) bone = o; });
    if (!bone) throw new Error(`falta el hueso ${n}`);
    return bone;
  });
  const p = new THREE.Vector3();
  const rows = [];
  for (const speed of speeds) {
    for (const [name, deg] of directions) {
      const a = (deg * Math.PI) / 180;
      // Ejes del avatar con yaw 0: al frente +Z y a la izquierda +X (soldierAvatar.js: fwd = vx·sen + vz·cos)
      const vx = Math.sin(a) * speed;
      const vz = Math.cos(a) * speed;
      root.position.set(0, 0, 0);
      root.rotation.y = 0;
      const tracks = [[], []];
      const steps = Math.round((WARM_S + MEASURE_S) / DT);
      for (let i = 0; i < steps; i++) {
        root.position.x += vx * DT;
        root.position.z += vz * DT;
        avatar.animate(i * 0.2, PLAYER_STATE.GROUND, 'assault_rifle', -0.05, crouch ? MOVE_MODE.CROUCH_WALK : MOVE_MODE.WALK, DT, false, crouch, false, speed, -1, null);
        if (i * DT < WARM_S) continue;
        root.updateMatrixWorld(true);
        for (let f = 0; f < 2; f++) {
          feet[f].getWorldPosition(p);
          tracks[f].push({ x: p.x, y: p.y, z: p.z });
        }
      }
      const l = footSlide(tracks[0], DT);
      const r = footSlide(tracks[1], DT);
      const slide = (l.slide + r.slide) / 2;
      rows.push({ speed, dir: name, slide: +slide.toFixed(2), pct: Math.round((slide / speed) * 100), planted: +((l.planted + r.planted) / 2).toFixed(2) });
    }
  }
  return { id, rows };
}

async function main() {
  if (process.argv.includes('--sin-loco')) fileOverrides.set('soldier_loco.anim.glb', 'no-existe.glb');
  if (process.argv.includes('--sin-loco') || process.argv.includes('--sin-loco8')) fileOverrides.set('soldier_loco8.anim.glb', 'no-existe.glb');
  const { id, rows } = await measureSlide({ id: ID, crouch: CROUCH });
  if (JSON_OUT) {
    console.log(JSON.stringify({ id, rows }));
    return;
  }
  console.log(`Patinaje de los pies (${id}): velocidad del pie apoyado, en m/s y como parte de la velocidad del cuerpo`);
  for (const speed of SPEEDS) {
    console.log(`\n  a ${speed} m/s`);
    for (const r of rows.filter((x) => x.speed === speed)) {
      console.log(`    ${r.dir.padEnd(11)} ${r.slide.toFixed(2).padStart(5)} m/s  ${String(r.pct).padStart(3)} %   (apoyado el ${Math.round(r.planted * 100)} % del tiempo)`);
    }
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  await main();
  process.exit(0);
}
