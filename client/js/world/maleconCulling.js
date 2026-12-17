// client/js/world/maleconCulling.js
// Recorte por instancia del Gran Malecón del Río. Su vegetación y sus props instanciados (monte del borde: ~11.800
// árboles, racimos de uva, árboles de los lotes, arbustos, palmeras, bancas, barandas...) van en InstancedMesh con
// frustumCulled = false y todas sus instancias, así que cada fotograma se dibujaba el mapa entero, también lo de detrás
// de la cámara (~10 millones de triángulos en cualquier punto). Aquí, antes de cada dibujo, cada malla solo lleva las
// instancias que tocan la cámara (instanceCulling.js; los TreeLodSet con su propio cull). La imagen no cambia: lo que
// queda fuera del frustum no se ve, y lo que proyecta sombra a menos de SHADOW_KEEP_DISTANCE se dibuja siempre.
// Mismo criterio de recálculo que la vegetación del Cocora (visibility.js): al moverse 0.5 m o girar 4° (el margen
// angular de 0.08 rad lo cubre), al cambiar el campo de visión, o cuando el juego cambia una instancia.

import * as THREE from 'three';
import { InstanceCuller } from './instanceCulling.js';
import { FOLIAGE_CULL_MARGIN, SHADOW_KEEP_DISTANCE } from './visibility.js';

const CULL_MOVE = 0.5;
const CULL_TURN_COS = Math.cos((4 * Math.PI) / 180);
const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _eye = new THREE.Vector3();
const _dir = new THREE.Vector3();

export const maleconCullingMethods = {
  /** Con el Malecón ya armado: registra sus InstancedMesh sin recorte de three y los TreeLodSet. */
  setupMaleconCulling() {
    const ms = this.maleconState;
    if (!ms?.root) return;
    // ?sinrecorte: sin este recorte (para comparar antes/después con tools/perf/malecon_fps.mjs)
    if (typeof window !== 'undefined' && new URLSearchParams(window.location?.search || '').has('sinrecorte')) return;
    const roots = [ms.root, ...this.foliageGroup.children.filter((g) => /^MaleconFoliage_/.test(g.name))];
    ms.root.updateMatrixWorld(true);
    for (const r of roots) r.updateMatrixWorld(true);
    const cullers = [];
    for (const root of roots) {
      root.traverse((o) => {
        if (!o.isInstancedMesh || o.frustumCulled !== false || o.userData.treeLod || o.userData.culler || o.count < 2) return;
        const c = new InstanceCuller(o).trackWrites();
        o.userData.culler = c;
        // Matriz de mundo con la que se calcularon sus esferas: si la malla se mueve (cuelga de algo animado), se deja
        // de recortar y se dibuja entera, como antes
        c.world0 = Float32Array.from(o.matrixWorld.elements);
        c.moving = false;
        cullers.push(c);
      });
    }
    for (const set of ms.treeLods) set.enableCulling();
    ms.culling = { cullers, sets: ms.treeLods, x: NaN, y: 0, z: 0, dx: 0, dy: 0, dz: 0, p0: 0, p5: 0 };
  },

  /**
   * Antes de cada dibujo (lights.js: updateRenderBudget), con la cámara del fotograma.
   * @param {THREE.Camera} camera
   */
  updateMaleconCulling(camera) {
    const mc = this.maleconState?.culling;
    if (!mc || !camera) return;
    camera.updateMatrixWorld();
    camera.getWorldPosition(_eye);
    camera.getWorldDirection(_dir);
    const pe = camera.projectionMatrix.elements;
    const due =
      (_eye.x - mc.x) ** 2 + (_eye.y - mc.y) ** 2 + (_eye.z - mc.z) ** 2 > CULL_MOVE * CULL_MOVE ||
      !(_dir.x * mc.dx + _dir.y * mc.dy + _dir.z * mc.dz >= CULL_TURN_COS) ||
      Math.abs(pe[0] - mc.p0) > 1e-4 ||
      Math.abs(pe[5] - mc.p5) > 1e-4;
    if (!due) {
      let pending = false;
      for (let i = 0; !pending && i < mc.cullers.length; i++) pending = mc.cullers[i].dirty;
      for (let i = 0; !pending && i < mc.sets.length; i++) pending = mc.sets[i].partitionDirty;
      if (!pending) return;
    } else {
      mc.x = _eye.x;
      mc.y = _eye.y;
      mc.z = _eye.z;
      mc.dx = _dir.x;
      mc.dy = _dir.y;
      mc.dz = _dir.z;
      mc.p0 = pe[0];
      mc.p5 = pe[5];
    }
    _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    // Lo de detrás solo se conserva por su sombra: sin sombra del sol (teléfonos), nada
    const keep = this.sunLight?.castShadow === false ? 0 : SHADOW_KEEP_DISTANCE;
    for (let i = 0; i < mc.cullers.length; i++) {
      const c = mc.cullers[i];
      if (c.moving) {
        if (c.dirty) c.restore(); // (sus cambios de instancia se suben igual)
        continue;
      }
      if (!due && !c.dirty) continue;
      const w = c.mesh.matrixWorld.elements;
      let moved = false;
      for (let e = 0; e < 16 && !moved; e++) moved = Math.abs(w[e] - c.world0[e]) > 1e-4;
      if (moved) {
        c.moving = true;
        c.restore();
        continue;
      }
      c.cull(_frustum, _eye, c.mesh.castShadow ? keep : 0, FOLIAGE_CULL_MARGIN);
    }
    for (let i = 0; i < mc.sets.length; i++) {
      const s = mc.sets[i];
      if (due || s.partitionDirty) s.cull(_frustum, _eye, keep, FOLIAGE_CULL_MARGIN);
    }
  }
};
