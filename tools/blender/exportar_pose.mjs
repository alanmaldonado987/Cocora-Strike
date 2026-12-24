// tools/blender/exportar_pose.mjs
// Saca de un personaje del juego la pose de una postura (la que pinta avatar.animate) como giros de cada hueso respecto al
// reposo, en el espacio del modelo, para reproducirla en Blender con tools/blender/aplicar_pose.py.
// Uso: node tools/blender/exportar_pose.mjs <id> <postura> <segundo> <salida.json>   posturas: curarse, trepar, nadar, abatido...
import fs from 'node:fs';
import { loadAvatars } from '../lib/avatarNode.mjs';
import * as THREE from 'three';

const [id, postura, segundo, salida] = process.argv.slice(2);
if (!id || !postura || !salida) throw new Error('uso: exportar_pose.mjs <id> <postura> <segundo> <salida.json>');
const POSES = {
  curarse: { mode: 'idle', heal: true },
  reposo: { mode: 'idle' },
  trepar: { mode: 'vault_climb', speed: 2 },
  nadar: { mode: 'swim', state: 'swimming', speed: 3 },
  abatido: { mode: 'prone_crawl', speed: 1.1, downed: true },
  apuntar: { mode: 'idle', ads: true }
};
const p = POSES[postura];
if (!p) throw new Error(`postura desconocida: ${Object.keys(POSES).join(', ')}`);
const create = await loadAvatars({ weapons: true });
const { soldierTemplateFor } = await import('../../client/js/player/soldierAvatar.js');
const tpl = soldierTemplateFor(0, id);
const a = create('T', 0, false, null, id);
a.setWeapon('assault_rifle');
a.setAds?.(Boolean(p.ads));
a.setDowned?.(Boolean(p.downed));
const dt = 1 / 30, total = Number(segundo || 1.5);
for (let i = 0; i * dt < total; i++) a.animate(i * 0.2, p.state || 'ground', 'assault_rifle', -0.05, p.mode, dt, false, false, Boolean(p.heal), p.speed || 0, -1, null);
a.root.updateMatrixWorld(true);
const bones = new Map();
a.root.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
const hips = bones.get('Hips');
let bodyRoot = hips;
while (bodyRoot.parent && Math.abs(bodyRoot.scale.x - tpl.scale) > 1e-6 && Math.abs(bodyRoot.getWorldScale(new THREE.Vector3()).x - tpl.scale) > 1e-6) bodyRoot = bodyRoot.parent;
// bodyRoot: el cuerpo clonado (escala tpl.scale). Se mide en su espacio, el del .glb sin escalar (m)
const inv = new THREE.Matrix4().copy(bodyRoot.matrixWorld).invert();
const invQ = bodyRoot.getWorldQuaternion(new THREE.Quaternion()).invert();
tpl.scene.updateMatrixWorld(true);
const rest = new Map();
tpl.scene.traverse((o) => { if (o.isBone) rest.set(o.name, o); });
const out = [];
for (const [name, b] of bones) {
  const r = rest.get(name);
  if (!r) continue;
  const wq = b.getWorldQuaternion(new THREE.Quaternion()).premultiply(invQ);
  const rq = r.getWorldQuaternion(new THREE.Quaternion());
  const pos = b.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
  const rpos = r.getWorldPosition(new THREE.Vector3());
  out.push({ nombre: name, padre: b.parent?.isBone ? b.parent.name : null, q: wq.toArray(), qReposo: rq.toArray(), pos: pos.toArray(), posReposo: rpos.toArray() });
}
fs.writeFileSync(salida, JSON.stringify({ id, postura, segundo: total, huesos: out }, null, 1));
const grados = out.map((h) => ({ n: h.nombre, g: (2 * Math.acos(Math.min(1, Math.abs(new THREE.Quaternion().fromArray(h.q).dot(new THREE.Quaternion().fromArray(h.qReposo))))) * 180) / Math.PI })).filter((h) => h.g > 4).sort((x, y) => y.g - x.g);
console.log(`${postura} a los ${total} s: ${out.length} huesos; los que giran más de 4°:`);
for (const h of grados) console.log(`  ${h.n.padEnd(18)} ${h.g.toFixed(0)}°`);
process.exit(0);
