// client/js/player/weaponAnchors.js
// Mide un arma ya construida (espacio local: +Z cañón, +Y arriba, origen cerca de la empuñadura) y deduce, a partir de su
// geometría real, la línea de mira (altura y posición del alza/riel), la empuñadura y el apoyo de la mano de soporte.
// Se calcula UNA vez por modelo (lanzando rayos verticales sobre sus mallas): sirve para cualquier variante.
import * as THREE from 'three';

const _ray = new THREE.Raycaster();
// Todas las capas: el avatar del jugador que se mira desde sus ojos (spectator.js) pasa a otra capa y con la 0 sola
// ningún rayo tocaba el arma (apoyo sin medir)
_ray.layers.enableAll();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const STEP = 0.01;
const XS = [-0.02, 0, 0.02];

/** Altura (m) de la línea de mira sobre el riel para cada tipo de mira (centro de la ventana sobre la base). */
export const OPTIC_AXIS_ABOVE_RAIL = { tube_small: 0.026, reflex: 0.026, holo: 0.03, scope_low: 0.03, scope: 0.034, scope_nv: 0.036 };

/**
 * Distancia (m) entre el ojo y la parte trasera de la mira (alza u óptica) al apuntar, por tipo de arma. Pistola y
 * revólver a medio brazo (0.5): a 0.3 los hombros, más bajos que el ojo, subían los antebrazos casi en vertical y
 * el dorso de las manos tapaba el alza.
 */
export const EYE_RELIEF = { pistol: 0.5, revolver: 0.5, smg: 0.15, shotgun: 0.17, assault_rifle: 0.17, rifle: 0.18, sniper: 0.1, lmg_m60: 0.18, sawed_off: 0.38, burst_pistol: 0.38, rapid_pistol: 0.38, burst_rifle: 0.2, battle_rifle: 0.18, drum_shotgun: 0.17, heavy_sniper: 0.1 };

/**
 * Fracción (desde la empuñadura hasta la boca) donde la mano de soporte agarra, por arma. Medidas sobre la silueta
 * lateral del arsenal: la escopeta 870 a media bomba y el AK-47 a media madera del guardamanos (al 0.37 caía en la
 * punta curva del cargador y la mano quedaba colgando bajo el arma).
 */
const SUPPORT_AT = { smg: 0.5, shotgun: 0.585, assault_rifle: 0.37, rifle: 0.56, sniper: 0.36, lmg_m60: 0.36, hmg_m2: 0.38, rocket_launcher: 0.45, sawed_off: 0.66, burst_pistol: 0.79, burst_rifle: 0.54, battle_rifle: 0.43, drum_shotgun: 0.59, heavy_sniper: 0.31 };
/** Armas cuyo apoyo va justo en SUPPORT_AT (sin buscar el tramo plano de la panza: ahí está la bomba o el cargador). */
const SUPPORT_EXACT = new Set(['shotgun', 'rifle', 'sawed_off', 'burst_pistol', 'burst_rifle']);
/**
 * Hasta cuánto puede cambiar la panza (m) en el tramo por el que el apoyo retrocede (supportBackZ). La escopeta, menos:
 * la bomba (panza a 3.6 cm) y el tubo del cargador detrás (a 4-5 cm) casi enrasan, y con 3 cm la mano acababa en el
 * cajón en vez de en la bomba.
 */
const SUPPORT_BACK_TOL = { shotgun: 0.006 };
const SIGHT_WINDOW = { pistol: [0.02, 0.9], revolver: [0.02, 0.9], burst_pistol: [0.02, 0.9], rapid_pistol: [0.02, 0.9], sawed_off: [0.02, 0.9] };

const under = (o, root) => {
  for (let p = o; p; p = p.parent) if (p === root) return true;
  return false;
};

/**
 * @param {THREE.Object3D} root arma (grupo con userData.muzzleTip)
 * @param {string} slot id de arma
 */
export function measureWeapon(root, slot) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const skip = [root.userData.muzzleFlash, root.userData.propMount].filter(Boolean);
  const meshes = [];
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || o.userData.isOptic) return;
    if (skip.some((s) => under(o, s))) return;
    meshes.push(o);
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    tmp.copy(o.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    box.union(tmp);
  });
  if (!meshes.length || box.isEmpty()) return null;
  const rearZ = box.min.z;
  const frontZ = box.max.z;
  const L = frontZ - rearZ;
  const n = Math.max(4, Math.ceil(L / STEP));
  const top = new Float32Array(n).fill(NaN);
  const bot = new Float32Array(n).fill(NaN);
  const cast = (x, z, up) => {
    _o.set(x, up ? box.min.y - 0.3 : box.max.y + 0.3, z).applyMatrix4(root.matrixWorld);
    _d.set(0, up ? 1 : -1, 0).transformDirection(root.matrixWorld);
    _ray.set(_o, _d);
    _ray.far = 10;
    const h = _ray.intersectObjects(meshes, false)[0];
    return h ? _p.copy(h.point).applyMatrix4(inv).y : NaN;
  };
  for (let i = 0; i < n; i++) {
    const z = rearZ + (i + 0.5) * STEP;
    let hi = -Infinity;
    let lo = Infinity;
    for (const x of XS) {
      const t = cast(x, z, false);
      const b = cast(x, z, true);
      if (t > hi) hi = t;
      if (b < lo) lo = b;
    }
    if (hi > -Infinity) top[i] = hi;
    if (lo < Infinity) bot[i] = lo;
  }
  const zAt = (i) => rearZ + (i + 0.5) * STEP;
  const idxOf = (z) => Math.max(0, Math.min(n - 1, Math.round((z - rearZ) / STEP - 0.5)));
  const w = SIGHT_WINDOW[slot] || [0.25, 0.75];
  const i0 = idxOf(rearZ + w[0] * L);
  const i1 = idxOf(rearZ + w[1] * L);
  let sightTop = -Infinity;
  for (let i = i0; i <= i1; i++) if (top[i] > sightTop) sightTop = top[i];
  if (!Number.isFinite(sightTop)) sightTop = box.max.y;
  // Tramo alto continuo más largo (cubierta del cajón / corredera): ahí va el riel y empieza el alza
  let bestS = i0, bestLen = 0, runS = -1;
  for (let i = i0; i <= i1 + 1; i++) {
    const ok = i <= i1 && top[i] >= sightTop - 0.014;
    if (ok && runS < 0) runS = i;
    if (!ok && runS >= 0) {
      if (i - runS > bestLen) { bestLen = i - runS; bestS = runS; }
      runS = -1;
    }
  }
  const mountZ = zAt(bestS + Math.max(0, bestLen - 1) / 2);
  const rearSightZ = zAt(bestS) - STEP / 2;
  // Punta delantera (alza delantera): si es más alta, la línea de mira pasa por encima de las dos
  const fi0 = idxOf(frontZ - 0.15 * L);
  let frontTop = -Infinity;
  for (let i = fi0; i < n; i++) if (top[i] > frontTop) frontTop = top[i];
  const lineY = Math.max(sightTop, frontTop) + 0.001;
  // Centro lateral del riel en el punto de montaje
  let xs = 0, xn = 0;
  for (let x = -0.05; x <= 0.0501; x += 0.01) {
    _o.set(x, box.max.y + 0.3, mountZ).applyMatrix4(root.matrixWorld);
    _d.set(0, -1, 0).transformDirection(root.matrixWorld);
    _ray.set(_o, _d);
    const h = _ray.intersectObjects(meshes, false)[0];
    if (h && _p.copy(h.point).applyMatrix4(inv).y >= sightTop - 0.012) { xs += x; xn++; }
  }
  const sightX = xn ? xs / xn : 0;
  // Empuñadura: la de la propia malla (gripPos) o, si no, el origen del modelo a media altura entre cajón y fondo
  const gp = root.userData.gripPos;
  const gripZ = gp ? gp.z : 0;
  let gripY;
  if (gp) gripY = gp.y;
  else {
    const gi = idxOf(gripZ);
    const t = Number.isFinite(top[gi]) ? top[gi] : 0;
    const b = Number.isFinite(bot[gi]) ? bot[gi] : -0.06;
    gripY = b + (t - b) * 0.45;
    // Pistolas: la empuñadura cuelga bajo la corredera; el centro de la mano va a media altura de esa parte baja
    if (slot === 'pistol' || slot === 'revolver') gripY = box.min.y * 0.5;
  }
  const tipZ = root.userData.muzzleTip ? root.userData.muzzleTip.position.z : frontZ;
  // Mano de soporte: bajo el guardamanos (o la bomba), a una fracción del tramo empuñadura-boca
  const sa = SUPPORT_AT[slot] ?? 0.5;
  const sz = slot === 'pistol' || slot === 'revolver' ? gripZ - 0.005 : gripZ + (tipZ - gripZ) * sa;
  // Guardamanos: el tramo de panza más alta y plana (delante del cargador), no el cargador ni la bomba colgante
  let szz = sz;
  const handgunSlot = slot === 'pistol' || slot === 'revolver';
  if (!handgunSlot) {
    const a0 = idxOf(gripZ + (tipZ - gripZ) * 0.3);
    const a1 = idxOf(tipZ - 0.06);
    let maxBot = -Infinity;
    for (let i = a0; i <= a1; i++) if (bot[i] > maxBot) maxBot = bot[i];
    let bs = -1, bl = 0, rs = -1;
    for (let i = a0; i <= a1 + 1; i++) {
      const ok = i <= a1 && bot[i] >= maxBot - 0.025;
      if (ok && rs < 0) rs = i;
      if (!ok && rs >= 0) { if (i - rs > bl) { bl = i - rs; bs = rs; } rs = -1; }
    }
    if (bs >= 0 && !SUPPORT_EXACT.has(slot)) szz = zAt(bs + (bl - 1) / 2);
    // El tramo plano puede caer en el tubo de gases o junto a la boca: la mano no pasa de la mitad del guardamanos
    const span = tipZ - gripZ;
    const lo = gripZ + span * (sa - 0.1);
    const hi = gripZ + span * (sa + 0.08);
    szz = span > 0 ? Math.min(hi, Math.max(lo, szz)) : Math.max(hi, Math.min(lo, szz));
  }
  const si = idxOf(szz);
  const sb = Number.isFinite(bot[si]) ? bot[si] : gripY;
  const handgun = slot === 'pistol' || slot === 'revolver';
  // Pistolas: la mano de apoyo envuelve la empuñadura por la izquierda (palma hacia el arma, dedos al frente).
  // Armas largas: C bajo el guardamanos / la bomba (palma hacia arriba, dedos rodean por la derecha).
  const support = handgun
    ? { x: 0.03, y: gripY, z: gripZ, style: 'side' }
    : { x: 0, y: sb - 0.018, z: szz, style: 'under' };
  // Hasta dónde puede retroceder el apoyo (armas largas, tercera persona: el brazo estirado no llega) sin salir de la
  // panza plana del guardamanos: el cargador o la bomba colgante cortan el tramo (con media palma de margen)
  let backI = si;
  const backTol = SUPPORT_BACK_TOL[slot] ?? 0.03;
  if (!handgun && Number.isFinite(bot[si])) while (backI > 0 && Number.isFinite(bot[backI - 1]) && Math.abs(bot[backI - 1] - bot[si]) <= backTol) backI--;
  const supportBackZ = Math.min(szz, zAt(backI) + (SUPPORT_BACK_TOL[slot] ? 0.025 : 0.04));
  const out = { frontTop, box, rearZ, frontZ, mountZ, rearSightZ, sightTop, lineY, sightX, grip: { x: 0, y: gripY, z: gripZ }, support, supportBackZ, step: STEP, bot, topAt: (z) => top[idxOf(z)], botAt: (z) => bot[idxOf(z)] };
  // Miras de hierro y riel conocidos (ironSights.js): mandan sobre lo medido con rayos
  const iron = root.userData.ironLine;
  if (iron) {
    out.rearSightZ = iron.rz;
    out.lineY = iron.ry;
    out.frontTop = iron.fy;
    out.frontSightZ = iron.fz;
    out.sightX = iron.x ?? 0;
    out.fixedLine = true;
  }
  const rail = root.userData.rail;
  if (rail) {
    out.sightTop = rail.top;
    out.mountZ = (rail.z0 + rail.z1) / 2;
  }
  return out;
}
