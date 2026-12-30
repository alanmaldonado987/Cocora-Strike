// tools/medir_empunaduras.mjs
// Cuánto cierra la mano derecha cada arma: con el avatar del juego en guardia (Node, tools/lib/avatarNode.mjs), prueba
// cierres de la mano de cinco dedos (handModel.js, la que se ve) con el mismo applyHandGrip del juego y elige el que deja
// las YEMAS más pegadas a la empuñadura:
//   - medio, anular y meñique (el índice va en el gatillo): nudillos y falanges juntos, en la proporción del agarre
//     'handle'; el cierre con la menor distancia media de las tres yemas al arma;
//   - el pulgar aparte, igual con su yema.
// Contar cualquier punto de la piel no sirve: la base de los dedos y el índice siempre rozan el arma.
// En la mano el arma no se mueve respecto al hueso de la mano, así que basta la guardia de reposo. Por arma se toma la
// mediana de los personajes con dedos: es la tabla HANDLE_GRIPS de client/js/player/handGrip.js.
// Uso: node tools/medir_empunaduras.mjs [--armas pistol,smg] [--personajes base,comando] [--detalle]
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { loadAvatars } from './lib/avatarNode.mjs';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const create = await loadAvatars({ weapons: true });
const { CHARACTER_VARIANTS } = await import('../client/js/player/characterModels.js');
const { GRIP_POSES, applyHandGrip, handleGripFor } = await import('../client/js/player/handGrip.js');

export const HANDLE_WEAPONS = Object.freeze(['pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'sawed_off', 'burst_pistol', 'rapid_pistol', 'burst_rifle', 'battle_rifle', 'drum_shotgun', 'heavy_sniper', 'lmg_m60', 'rocket_launcher', 'javelin']);
const WEAPONS = opt('--armas') ? opt('--armas').split(',') : HANDLE_WEAPONS;
const WHO = (opt('--personajes') || ['base', ...CHARACTER_VARIANTS.map((v) => v.id)].join(',')).split(',');
const RATIO = GRIP_POSES.handle.f2 / GRIP_POSES.handle.f1;
const RANGE = { f1: [0.5, 1.8], thumb: [0.2, 1.5] };
const STEP = 0.02;
const shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };

/** Malla del arma en la mano, en el mundo, con su árbol de distancias. */
function weaponBVH(weapon) {
  const pos = [], idx = [];
  const v = new THREE.Vector3();
  weapon.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || !shown(o) || o.userData.isOptic) return;
    const g = o.geometry, p = g.attributes.position, base = pos.length / 3;
    for (let i = 0; i < p.count; i++) pos.push(...v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).toArray());
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) idx.push(base + i);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return new MeshBVH(geo);
}

/**
 * Cierre de la mano derecha que deja las yemas en la empuñadura, para un personaje y un arma. null si no tiene la mano
 * de cinco dedos. tips: distancia media (m) de las yemas al arma con el agarre de siempre y con el medido.
 */
export function measureGrip(who, weaponId) {
  const a = create('T', 0, false, null, who);
  a.setWeapon(weaponId);
  for (let i = 0; i < 30; i++) a.animate(i * 0.2, 'ground', weaponId, -0.05, 'idle', 1 / 30, false, false, false, 0, -1, null);
  a.root.updateMatrixWorld(true);
  let weapon = null;
  a.root.traverse((o) => { if (!weapon && o.userData?.forendGripPos && shown(o)) weapon = o; });
  const rig = a.handRigs?.Right;
  const five = rig?.five;
  if (!five || !weapon) {
    a.dispose?.();
    return null;
  }
  // Huesos en orden de padre a hijo (el avatar calcula sus matrices solo al animar: avatarMatrices.js)
  const order = [...five.fingers.flatMap((f) => f.bones), ...(five.thumb ? five.thumb.bones : [])];
  const wrap = five.fingers.filter((f) => !f.index);
  const bvh = weaponBVH(weapon);
  const set = (c) => {
    applyHandGrip(rig, { ...c, index: GRIP_POSES.handle.index }, 0);
    for (const bn of order) {
      bn.matrix.compose(bn.position, bn.quaternion, bn.scale);
      bn.matrixWorld.multiplyMatrices(bn.parent.matrixWorld, bn.matrix);
    }
  };
  const tip = new THREE.Vector3();
  const axis = new THREE.Vector3();
  /** Yema de la última falange: su origen y, por su +Y, lo que mide la anterior por 0,8. */
  const tipGap = (last, prev) => {
    tip.setFromMatrixPosition(last.matrixWorld);
    axis.set(0, 1, 0).transformDirection(last.matrixWorld);
    tip.addScaledVector(axis, new THREE.Vector3().setFromMatrixPosition(last.matrixWorld).distanceTo(new THREE.Vector3().setFromMatrixPosition(prev.matrixWorld)) * 0.8);
    return bvh.closestPointToPoint(tip).distance;
  };
  const fingersGap = () => wrap.reduce((s, f) => s + tipGap(f.bones[2], f.bones[1]), 0) / wrap.length;
  const thumbGap = () => (five.thumb ? tipGap(five.thumb.bones[1], five.thumb.bones[0]) : NaN);
  const old = handleGripFor(weaponId);
  set(old);
  const before = { finger: fingersGap(), thumb: thumbGap() };
  const c = { f1: old.f1, f2: old.f2, thumb: old.thumb };
  let best = Infinity;
  for (let f = RANGE.f1[0]; f <= RANGE.f1[1] + 1e-9; f += STEP) {
    set({ f1: f, f2: f * RATIO, thumb: c.thumb });
    const g = fingersGap();
    if (g < best - 1e-5) { best = g; c.f1 = f; c.f2 = f * RATIO; }
  }
  if (five.thumb) {
    best = Infinity;
    for (let t = RANGE.thumb[0]; t <= RANGE.thumb[1] + 1e-9; t += STEP) {
      set({ f1: c.f1, f2: c.f2, thumb: t });
      const g = thumbGap();
      if (g < best - 1e-5) { best = g; c.thumb = t; }
    }
  }
  set(c);
  const after = { finger: fingersGap(), thumb: thumbGap() };
  // Hacia dónde queda la empuñadura de las yemas (media, en el espacio del arma, m): si es grande, no es el cierre sino
  // dónde va el arma en la palma
  const inv = weapon.matrixWorld.clone().invert();
  const off = new THREE.Vector3();
  for (const f of wrap) {
    tipGap(f.bones[2], f.bones[1]);
    const hit = bvh.closestPointToPoint(tip).point;
    off.add(hit.clone().applyMatrix4(inv).sub(tip.clone().applyMatrix4(inv)));
  }
  off.divideScalar(wrap.length);
  after.toGrip = off.toArray().map((x) => +(x * 100).toFixed(1));
  a.dispose?.();
  return { f1: +c.f1.toFixed(3), f2: +c.f2.toFixed(3), thumb: +c.thumb.toFixed(3), before, after };
}

const median = (xs) => { const s = [...xs].filter(Number.isFinite).sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
if (process.argv[1]?.endsWith('medir_empunaduras.mjs')) {
  const table = {};
  const detail = args.includes('--detalle');
  const cm = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1) : '—');
  for (const w of WEAPONS) {
    const rows = WHO.map((who) => [who, measureGrip(who, w)]).filter(([, r]) => r);
    const pick = { f1: median(rows.map(([, r]) => r.f1)), f2: median(rows.map(([, r]) => r.f2)), thumb: median(rows.map(([, r]) => r.thumb)) };
    table[w] = pick;
    const toGrip = [0, 1, 2].map((k) => median(rows.map(([, r]) => r.after.toGrip[k])));
    console.log(`${w.padEnd(16)} empuñadura respecto a las yemas (cm, x,y,z) ${toGrip.join(',')} | f1 ${pick.f1.toFixed(2)} f2 ${pick.f2.toFixed(2)} pulgar ${pick.thumb.toFixed(2)} | yemas antes ${cm(median(rows.map(([, r]) => r.before.finger)))} cm -> ${cm(median(rows.map(([, r]) => r.after.finger)))} | pulgar ${cm(median(rows.map(([, r]) => r.before.thumb)))} -> ${cm(median(rows.map(([, r]) => r.after.thumb)))} (mediana de ${rows.length})`);
    if (detail) for (const [who, r] of rows) console.log(`   ${who.padEnd(12)} f1 ${r.f1} f2 ${r.f2} pulgar ${r.thumb} | yemas ${cm(r.before.finger)} -> ${cm(r.after.finger)} | hacia la empuñadura (cm, arma x,y,z) ${r.after.toGrip}`);
  }
  console.log('\nHANDLE_GRIPS = {');
  for (const [w, p] of Object.entries(table)) console.log(`  ${w}: grip(${p.f1.toFixed(2)}, ${p.f2.toFixed(2)}, ${p.thumb.toFixed(2)}),`);
  console.log('}');
  process.exit(0);
}
