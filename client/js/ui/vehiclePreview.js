// client/js/ui/vehiclePreview.js
// Vista previa 3D de un vehículo (garaje del hangar, ui/testFieldPanel.js): un renderizador pequeño propio sobre un
// <canvas> del panel, con el mismo modelo del juego (world/vehicleModels.js) girando sobre una plataforma. Solo dibuja
// mientras está en marcha (start/stop) y se crea al usarlo por primera vez.

import * as THREE from 'three';
import { createVehicleModel } from '../world/vehicleModels.js';

/**
 * @param {HTMLCanvasElement} canvas
 */
export function createVehiclePreview(canvas) {
  /** @type {THREE.WebGLRenderer | null} */
  let renderer = null;
  let scene = null;
  let camera = null;
  let turntable = null;
  let current = null;
  let raf = 0;
  let last = 0;

  function init() {
    if (renderer) return;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);
    scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x3f3f46, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(6, 10, 8);
    scene.add(sun);
    turntable = new THREE.Group();
    scene.add(turntable);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.08, 48), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 }));
    disc.name = 'disc';
    disc.position.y = -0.04;
    turntable.add(disc);
  }

  /** Muestra el vehículo `type`, encuadrado. */
  function show(type) {
    init();
    if (current) turntable.remove(current);
    current = null;
    let model;
    try {
      model = createVehicleModel(type);
    } catch (err) {
      console.warn('[garaje] vista previa', type, err?.message || err);
      return;
    }
    // Centrado sobre la plataforma, apoyado en ella
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    model.position.set(-center.x, -box.min.y, -center.z);
    const holder = new THREE.Group();
    holder.add(model);
    turntable.add(holder);
    current = holder;
    const radius = Math.max(size.x, size.z) * 0.62 + 0.3;
    const disc = turntable.getObjectByName('disc');
    disc.scale.set(radius, 1, radius);
    const span = Math.max(size.x, size.y * 1.3, size.z);
    camera.position.set(span * 1.25, span * 0.62 + size.y * 0.3, span * 1.45);
    camera.lookAt(0, size.y * 0.42, 0);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!renderer) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w && h && (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio()))) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    turntable.rotation.y += dt * 0.6;
    // Rotores girando despacio, para que se note qué es
    const parts = current?.children[0]?.userData?.parts;
    if (parts?.mainRotor) parts.mainRotor.rotation.y += dt * 6;
    if (parts?.tailRotor) parts.tailRotor.rotation.x += dt * 10;
    renderer.render(scene, camera);
  }

  return {
    show,
    start() {
      init();
      if (!raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    },
    stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }
  };
}
