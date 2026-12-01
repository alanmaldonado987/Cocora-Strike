// client/js/world/gunFx.js
// Efectos de disparo en el mundo: vainas que salen expulsadas por la derecha del arma, giran, rebotan en el suelo y
// quedan unos segundos; y humo que sale de la boca del cañón y sube despacio.
// - Vainas: dos InstancedMesh (latón y cartucho rojo de escopeta) con física simple en CPU (gravedad, rebote
//   contra el piso, rozamiento). Al llenarse el pool se recicla la más vieja.
// - Humo: pool fijo de sprites con textura suave; cada uno crece y se desvanece.
// Solo visual: cada cliente lo dibuja para los disparos cercanos (los lejanos no se verían).

import * as THREE from 'three';

const CASING_CAPACITY = 140;
const SHELL_CAPACITY = 40;
const SMOKE_POOL = 48;
const CASING_LIFE = 9; // s que una vaina queda en el suelo
const CASING_FADE = 1.2; // s del final en que se encoge hasta desaparecer
const MAX_FX_DISTANCE = 90;
const GRAVITY = 9.8;

// Tamaño de la vaina (radio, largo en m) y humo por arma; sin vaina: revólver (no expulsa), armas blancas y lanzadores
const CASINGS = {
  pistol: { r: 0.0048, l: 0.019 },
  smg: { r: 0.0048, l: 0.019 },
  assault_rifle: { r: 0.0052, l: 0.045 },
  rifle: { r: 0.0058, l: 0.039 },
  sniper: { r: 0.0068, l: 0.064 },
  lmg_m60: { r: 0.0058, l: 0.051 },
  hmg_m2: { r: 0.0095, l: 0.099 },
  shotgun: { shell: true, r: 0.0105, l: 0.068 }
};
const SMOKE = {
  pistol: 0.7,
  revolver: 0.9,
  smg: 0.6,
  assault_rifle: 0.8,
  rifle: 0.9,
  sniper: 1.3,
  shotgun: 1.4,
  lmg_m60: 0.9,
  hmg_m2: 1.4,
  rocket_launcher: 2.6,
  mortar_60mm: 2.2,
  tatuco: 2.0
};

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function smokeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(230,230,228,0.75)');
  grad.addColorStop(0.45, 'rgba(200,200,198,0.35)');
  grad.addColorStop(1, 'rgba(180,180,178,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCasingBatch(scene, geo, material, capacity) {
  const mesh = new THREE.InstancedMesh(geo, material, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.name = 'shellCasings';
  scene.add(mesh);
  const items = [];
  let next = 0;
  return {
    mesh,
    items,
    spawn(x, y, z, vx, vy, vz, scale) {
      const it = items[next] || (items[next] = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, age: 0, rest: false, scale: 1, bounces: 0 });
      Object.assign(it, { x, y, z, vx, vy, vz, age: 0, rest: false, scale, bounces: 0 });
      it.rx = Math.random() * Math.PI;
      it.ry = Math.random() * Math.PI;
      it.rz = Math.PI / 2;
      it.wx = (Math.random() - 0.5) * 30;
      it.wy = (Math.random() - 0.5) * 20;
      it.wz = (Math.random() - 0.5) * 30;
      next = (next + 1) % capacity;
      mesh.count = Math.min(capacity, Math.max(mesh.count, items.length));
    },
    clear() {
      items.length = 0;
      mesh.count = 0;
      next = 0;
    }
  };
}

/**
 * @param {THREE.Scene} scene
 * @param {() => any} getMap mapa vigente (piso para que las vainas reboten)
 * @param {() => {x:number,y:number,z:number}} getViewer posición del jugador local
 */
export function createGunFx(scene, getMap, getViewer) {
  // Vainas: cilindros pequeños de latón con un poco de brillo; cartuchos rojos con base dorada
  const brass = new THREE.MeshStandardMaterial({ color: '#c9a03a', metalness: 0.85, roughness: 0.32 });
  const red = new THREE.MeshStandardMaterial({ color: '#b91c1c', metalness: 0.1, roughness: 0.55 });
  const casingGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
  const casings = createCasingBatch(scene, casingGeo, brass, CASING_CAPACITY);
  const shells = createCasingBatch(scene, casingGeo, red, SHELL_CAPACITY);

  // Humo: sprites reciclados
  const smokeTex = smokeTexture();
  const smoke = [];
  for (let i = 0; i < SMOKE_POOL; i++) {
    const mat = new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0 });
    const sp = new THREE.Sprite(mat);
    sp.visible = false;
    sp.renderOrder = 2;
    scene.add(sp);
    smoke.push({ sp, age: 0, life: 1, vx: 0, vy: 0, vz: 0, size0: 0.1, size1: 0.5, alpha: 0.5 });
  }
  let smokeNext = 0;

  function spawnSmoke(x, y, z, vx, vy, vz, size0, size1, life, alpha) {
    const s = smoke[smokeNext];
    smokeNext = (smokeNext + 1) % SMOKE_POOL;
    Object.assign(s, { age: 0, life, vx, vy, vz, size0, size1, alpha });
    s.sp.position.set(x, y, z);
    s.sp.material.rotation = Math.random() * Math.PI * 2;
    s.sp.visible = true;
  }

  /**
   * Un disparo: humo en la boca del cañón y una vaina expulsada hacia la derecha.
   * @param {{ weapon: string, muzzle: {x:number,y:number,z:number}, forward: {x:number,y:number,z:number} }} shot
   */
  function emitShot({ weapon, muzzle, forward }) {
    if (!muzzle || !forward) return;
    const viewer = getViewer();
    if (viewer && Math.hypot(muzzle.x - viewer.x, muzzle.y - viewer.y, muzzle.z - viewer.z) > MAX_FX_DISTANCE) return;
    const fl = Math.hypot(forward.x, forward.y, forward.z) || 1;
    const fx = forward.x / fl;
    const fy = forward.y / fl;
    const fz = forward.z / fl;
    // Derecha del tirador (horizontal) = adelante x arriba = (-fz, 0, fx)
    const rl = Math.hypot(fz, fx) || 1;
    const rx = -fz / rl;
    const rz = fx / rl;

    // Humo: un soplo rápido hacia delante y volutas que suben despacio
    const amount = SMOKE[weapon] ?? 0.7;
    if (amount > 0) {
      spawnSmoke(muzzle.x + fx * 0.05, muzzle.y + fy * 0.05, muzzle.z + fz * 0.05, fx * 1.6, fy * 1.6 + 0.25, fz * 1.6, 0.05 * amount, 0.32 * amount, 0.55, 0.5);
      spawnSmoke(muzzle.x, muzzle.y, muzzle.z, fx * 0.25 + (Math.random() - 0.5) * 0.15, 0.45, fz * 0.25, 0.04 * amount, 0.42 * amount, 1.3 + Math.random() * 0.5, 0.32);
    }

    // Vaina: sale de la ventana de expulsión (un poco atrás de la boca), hacia la derecha y arriba
    const cfg = CASINGS[weapon];
    if (!cfg) return;
    const back = weapon === 'pistol' ? 0.12 : 0.32;
    const ex = muzzle.x - fx * back + rx * 0.03;
    const ey = muzzle.y - fy * back + 0.02;
    const ez = muzzle.z - fz * back + rz * 0.03;
    const side = 2.2 + Math.random() * 1.1;
    const up = 1.6 + Math.random() * 1.0;
    const batch = cfg.shell ? shells : casings;
    batch.spawn(ex, ey, ez, rx * side - fx * 0.4, up, rz * side - fz * 0.4, cfg);
  }

  function stepCasings(batch, dt, map) {
    const { mesh, items } = batch;
    let any = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      it.age += dt;
      const cfg = it.scale;
      if (it.age > CASING_LIFE) {
        _m.makeScale(0, 0, 0);
        mesh.setMatrixAt(i, _m);
        continue;
      }
      any = true;
      if (!it.rest) {
        it.vy -= GRAVITY * dt;
        it.x += it.vx * dt;
        it.y += it.vy * dt;
        it.z += it.vz * dt;
        it.rx += it.wx * dt;
        it.ry += it.wy * dt;
        it.rz += it.wz * dt;
        const floor = map?.getFloorBelowY ? map.getFloorBelowY(it.x, it.y + 0.25, it.z) : -Infinity;
        if (it.y <= floor + cfg.r) {
          it.y = floor + cfg.r;
          if (Math.abs(it.vy) > 0.9 && it.bounces < 3) {
            // Rebote metálico: pierde casi toda la energía y gira más
            it.vy = -it.vy * 0.32;
            it.vx *= 0.45;
            it.vz *= 0.45;
            it.wx *= 0.6;
            it.wz *= 0.6;
            it.bounces++;
          } else {
            it.rest = true;
            it.rx = Math.PI / 2; // queda acostada
            it.rz = 0;
          }
        }
      }
      // Últimos segundos: se encoge (no hay transparencia por instancia)
      const fade = Math.min(1, Math.max(0, (CASING_LIFE - it.age) / CASING_FADE));
      _p.set(it.x, it.y, it.z);
      _q.setFromEuler(_e.set(it.rx, it.ry, it.rz));
      _s.set(cfg.r * fade, cfg.l * fade, cfg.r * fade);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(i, _m);
    }
    if (items.length) mesh.instanceMatrix.needsUpdate = true;
    return any;
  }

  function update(dt) {
    const map = getMap();
    stepCasings(casings, dt, map);
    stepCasings(shells, dt, map);
    for (const s of smoke) {
      if (!s.sp.visible) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.sp.visible = false;
        continue;
      }
      const k = s.age / s.life;
      const drag = Math.exp(-2.5 * dt);
      s.vx *= drag;
      s.vz *= drag;
      s.vy = s.vy * drag + 0.35 * dt; // el humo caliente sube
      s.sp.position.x += s.vx * dt;
      s.sp.position.y += s.vy * dt;
      s.sp.position.z += s.vz * dt;
      const size = s.size0 + (s.size1 - s.size0) * Math.sqrt(k);
      s.sp.scale.set(size, size, size);
      s.sp.material.opacity = s.alpha * (1 - k) * Math.min(1, s.age * 12);
    }
  }

  function clear() {
    casings.clear();
    shells.clear();
    for (const s of smoke) s.sp.visible = false;
  }

  return { emitShot, update, clear };
}
