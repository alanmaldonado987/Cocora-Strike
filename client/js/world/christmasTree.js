// client/js/world/christmasTree.js
// Animación del árbol de Navidad gigante de la Plaza de Salento (map.christmasTree): las luces de colores titilan
// desfasadas y la estrella de la cúspide gira despacio.
// Mixin de VoxelWorld (usa `this` como el mundo).

/** Fase de cada color de luz (mismas del proyecto): titilan en ola. */
const LIGHT_PHASES = [0, 1.3, 2.6, 3.9, 5.2];
/** Emisión de la estrella de la cúspide (su material traía un dorado apagado, #b27b20 a 1,05). */
const STAR_GLOW = Object.freeze({ color: '#ffd27a', intensity: 1.6 });
/** Solo se anima cerca (m): de lejos no se nota y se ahorra el trabajo. */
const ANIMATE_DIST = 420;

export const christmasTreeMethods = {
  /** Prepara el árbol ya colocado: materiales de las luces y la estrella. */
  setupChristmasTree(model, tree) {
    const lights = [];
    const stars = [];
    const seen = new Set();
    model.traverse((o) => {
      if (!o.isMesh) return;
      const m = /** @type {any} */ (o.material);
      const light = /Luz_navidad_(\d)/.exec(m?.name || '');
      if (light && !seen.has(m)) {
        seen.add(m);
        lights.push({ mat: m, base: m.emissiveIntensity, phase: LIGHT_PHASES[(Number(light[1]) - 1) % LIGHT_PHASES.length] });
      }
      if (/^Estrella_(principal|cruzada)/.test(o.name)) {
        // La estrella encendida: dorado claro, lo bastante para que el brillo del postproceso la tome
        if (m?.emissive && !seen.has(m)) {
          seen.add(m);
          m.emissive.set(STAR_GLOW.color);
          m.emissiveIntensity = STAR_GLOW.intensity;
        }
        o.matrixAutoUpdate = true;
        stars.push({ mesh: o, base: o.rotation.y, dir: o.name.includes('cruzada') ? -1 : 1 });
      }
    });
    this.christmasTreeAnim = { tree, lights, stars };
  },

  /** Titileo de las luces y giro de la estrella. */
  updateChristmasTree(dt, timeSec, viewerPos) {
    const anim = this.christmasTreeAnim;
    if (!anim) return;
    if (viewerPos && anim.tree && Math.hypot(viewerPos.x - anim.tree.x, viewerPos.z - anim.tree.z) > ANIMATE_DIST) return;
    for (const l of anim.lights) {
      // Entre 35 % y 100 % del brillo, con un destello corto de vez en cuando
      const w = 0.5 + 0.5 * Math.sin(timeSec * 2.1 + l.phase);
      const sparkle = Math.max(0, Math.sin(timeSec * 7.3 + l.phase * 2.7)) ** 12 * 0.6;
      l.mat.emissiveIntensity = l.base * (0.35 + 0.65 * w + sparkle);
    }
    for (const s of anim.stars) s.mesh.rotation.y = s.base + s.dir * timeSec * 0.35;
  }
};
