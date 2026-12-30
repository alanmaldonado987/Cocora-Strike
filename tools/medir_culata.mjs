// tools/medir_culata.mjs
// Cuánto se mete el arma en el tronco (pecho, hombros, cuello, cadera; ropa incluida) con el avatar del juego en Node
// (tools/lib/avatarNode.mjs): puntos del arma que quedan por dentro de la piel del tronco y lo más hondo, en guardia,
// apuntando y caminando. La corrige client/js/player/tpChest.js; esto la mide.
// Uso: node tools/medir_culata.mjs [--armas assault_rifle,rifle] [--personajes base,comando] [--json salida.json]
import fs from 'node:fs';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { loadAvatars } from './lib/avatarNode.mjs';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const create = await loadAvatars({ weapons: true });
const { CHARACTER_VARIANTS } = await import('../client/js/player/characterModels.js');

export const STOCK_WEAPONS = Object.freeze(['assault_rifle', 'rifle', 'smg', 'shotgun', 'sniper', 'burst_rifle', 'battle_rifle', 'drum_shotgun', 'heavy_sniper', 'lmg_m60']);
export const STOCK_POSES = Object.freeze({
  guardia: { mode: 'idle' },
  apuntando: { mode: 'idle', ads: true },
  caminando: { mode: 'walk', speed: 4.2 }
});
const TRUNK = /^(Spine|neck|Hips|LeftShoulder|RightShoulder)/;
const shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };

/** Puntos del arma dentro del tronco y lo más hondo (m), para un personaje, un arma y una postura de STOCK_POSES. */
export function measureStock(who, weaponId, poseName) {
  const pose = STOCK_POSES[poseName];
  const a = create('T', 0, false, null, who);
  a.setWeapon(weaponId);
  a.setAds?.(Boolean(pose.ads));
  for (let i = 0; i < 40; i++) {
    if (pose.speed) a.root.position.z += pose.speed / 30;
    a.animate(i * 0.2, 'ground', weaponId, -0.05, pose.mode, 1 / 30, false, false, false, pose.speed || 0, -1, null);
  }
  a.root.updateMatrixWorld(true);
  const skins = [];
  let weapon = null;
  a.root.traverse((o) => {
    if (o.isSkinnedMesh && shown(o) && o.geometry.index) skins.push(o);
    if (!weapon && o.userData?.forendGripPos && shown(o)) weapon = o;
  });
  const wp = [];
  const v = new THREE.Vector3();
  weapon.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || !shown(o)) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 2) wp.push(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).clone());
  });
  let inside = 0, deepest = 0, where = null;
  const winv = weapon.matrixWorld.clone().invert();
  const tri = new THREE.Triangle(), n = new THREE.Vector3();
  for (const m of skins) {
    const g = m.geometry, cnt = g.attributes.position.count, pos = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) { v.fromBufferAttribute(g.attributes.position, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld).toArray(pos, i * 3); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(g.index);
    const bvh = new MeshBVH(geo);
    const names = m.skeleton.bones.map((b) => b.name);
    for (const p of wp) {
      const h = bvh.closestPointToPoint(p);
      if (!h || h.distance > 0.1) continue;
      const f = h.faceIndex * 3, vi = g.index.array[f];
      let best = -1, bw = 0;
      for (let k = 0; k < 4; k++) { const w = g.attributes.skinWeight.getComponent(vi, k); if (w > bw) { bw = w; best = g.attributes.skinIndex.getComponent(vi, k); } }
      if (!TRUNK.test(names[best])) continue;
      tri.setFromAttributeAndIndices(geo.getAttribute('position'), g.index.array[f], g.index.array[f + 1], g.index.array[f + 2]);
      tri.getNormal(n);
      if (p.clone().sub(h.point).dot(n) < 0) {
        inside++;
        if (h.distance > deepest) { deepest = h.distance; where = { bone: names[best], weapon: p.clone().applyMatrix4(winv).toArray().map((x) => +x.toFixed(3)) }; }
      }
    }
  }
  a.dispose?.();
  return { inside, deepest, where };
}

if (process.argv[1]?.endsWith('medir_culata.mjs')) {
  const weapons = opt('--armas') ? opt('--armas').split(',') : STOCK_WEAPONS;
  const who = (opt('--personajes') || ['base', ...CHARACTER_VARIANTS.map((c) => c.id)].join(',')).split(',');
  const rows = [];
  for (const w of weapons) for (const p of Object.keys(STOCK_POSES)) for (const id of who) {
    const r = measureStock(id, w, p);
    rows.push({ arma: w, postura: p, personaje: id, puntos: r.inside, masHondoCm: +(r.deepest * 100).toFixed(1), donde: r.where });
    if (args.includes('--detalle')) console.log(`   ${w} ${p} ${id}: ${r.inside} puntos, ${(r.deepest * 100).toFixed(1)} cm en ${r.where?.bone} (arma ${r.where?.weapon})`);
  }
  // Resumen por arma y postura: lo peor y la mediana de lo más hondo
  const groups = new Map();
  for (const r of rows) { const k = `${r.arma}|${r.postura}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(r); }
  for (const [k, g] of groups) {
    const d = g.map((r) => r.masHondoCm).sort((x, y) => x - y);
    const worst = g.reduce((x, y) => (y.masHondoCm > x.masHondoCm ? y : x));
    console.log(`${k.padEnd(26)} mediana ${d[Math.floor(d.length / 2)].toFixed(1)} cm, peor ${worst.masHondoCm.toFixed(1)} cm (${worst.personaje}), sin meterse ${g.filter((r) => r.puntos === 0).length}/${g.length}`);
  }
  if (opt('--json')) fs.writeFileSync(opt('--json'), JSON.stringify(rows, null, 2));
  process.exit(0);
}
