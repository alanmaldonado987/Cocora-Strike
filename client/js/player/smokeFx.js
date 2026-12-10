// client/js/player/smokeFx.js
// Humo del gesto «Echarse un porro»: un hilo fino que sube de la punta encendida y bocanadas que salen de la boca al
// exhalar. Bocanadas = sprites con una textura suave compartida, en una reserva fija por avatar (sin crear objetos
// por fotograma), en el espacio del mundo: el humo se queda donde salió aunque el cuerpo se mueva.
// Cuándo se exhala lo decide quien lo usa (tiempos del clip en shared/emotes.js).

import * as THREE from 'three';

const POOL = 96;

let _texture = null;
function smokeTexture() {
  if (_texture) return _texture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(235,235,232,0.9)');
  grad.addColorStop(0.45, 'rgba(220,220,216,0.45)');
  grad.addColorStop(1, 'rgba(210,210,205,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  _texture = new THREE.CanvasTexture(c);
  return _texture;
}

const _v = new THREE.Vector3();

/**
 * exhale: 0 = no exhala, 0..1 = fuerza de la bocanada (la emite desde `mouth` hacia `dir`).
 * @returns {{ update(dt: number, opts: { parent: THREE.Object3D | null, lit: boolean, exhale: number,
 *   ember: THREE.Vector3 | null, mouth: THREE.Vector3 | null, dir: THREE.Vector3 }): void, clear(): void,
 *   dispose(): void, readonly puffs: number }}
 */
export function createSmokeFx() {
  const group = new THREE.Group();
  group.name = 'smokeFx';
  const puffs = [];
  for (let i = 0; i < POOL; i++) {
    const mat = new THREE.SpriteMaterial({ map: smokeTexture(), transparent: true, depthWrite: false, opacity: 0 });
    const s = new THREE.Sprite(mat);
    s.visible = false;
    s.userData = { life: 0, max: 1, vel: new THREE.Vector3(), from: 0.05, to: 0.3, alpha: 0.4 };
    group.add(s);
    puffs.push(s);
  }
  let next = 0;
  let trailAcc = 0;
  let exhaleAcc = 0;
  let alive = 0;

  function emit(pos, vel, life, from, to, alpha) {
    const s = puffs[next];
    next = (next + 1) % POOL;
    s.position.copy(pos);
    s.userData.vel.copy(vel);
    s.userData.life = 0;
    s.userData.max = life;
    s.userData.from = from;
    s.userData.to = to;
    s.userData.alpha = alpha;
    s.material.rotation = Math.random() * Math.PI * 2;
    s.visible = true;
  }

  return {
    update(dt, { parent, lit, exhale, ember, mouth, dir }) {
      if (parent && group.parent !== parent) parent.add(group);
      // Hilo de la punta encendida
      if (lit && ember) {
        trailAcc += dt;
        while (trailAcc > 0.11) {
          trailAcc -= 0.11;
          _v.set((Math.random() - 0.5) * 0.04, 0.22 + Math.random() * 0.1, (Math.random() - 0.5) * 0.04);
          emit(ember, _v, 1.8, 0.025, 0.2, 0.32);
        }
      }
      // Bocanada: sale de la boca hacia `dir` (adelante y arriba), más grande
      if (exhale > 0 && mouth) {
        exhaleAcc += dt;
        while (exhaleAcc > 0.04) {
          exhaleAcc -= 0.04;
          _v.copy(dir).multiplyScalar(0.45 + 0.5 * exhale + Math.random() * 0.15);
          _v.x += (Math.random() - 0.5) * 0.14;
          _v.y += Math.random() * 0.12;
          _v.z += (Math.random() - 0.5) * 0.14;
          emit(mouth, _v, 2.6, 0.06, 0.5 + Math.random() * 0.3, 0.55 * exhale);
        }
      }
      alive = 0;
      for (const s of puffs) {
        if (!s.visible) continue;
        const u = s.userData;
        u.life += dt;
        const k = u.life / u.max;
        if (k >= 1) {
          s.visible = false;
          continue;
        }
        alive++;
        u.vel.multiplyScalar(Math.max(0, 1 - dt * 1.4)); // el aire lo frena
        u.vel.y += dt * 0.12; // y sube despacio
        s.position.addScaledVector(u.vel, dt);
        s.scale.setScalar(u.from + (u.to - u.from) * Math.sqrt(k));
        s.material.opacity = u.alpha * Math.min(1, k * 6) * (1 - k);
      }
    },
    get puffs() {
      return alive;
    },
    /**
     * Quita ya todo el humo (el avatar deja de animarse: oculto o fuera de la partida). Sin esto las bocanadas, que
     * están en el mundo y solo se desvanecen al llamar a update, se quedarían quietas en el aire.
     */
    clear() {
      for (const s of puffs) {
        s.visible = false;
        s.material.opacity = 0;
        s.userData.life = 0;
      }
      trailAcc = 0;
      exhaleAcc = 0;
      alive = 0;
    },
    dispose() {
      group.removeFromParent();
      for (const s of puffs) s.material.dispose();
    }
  };
}
