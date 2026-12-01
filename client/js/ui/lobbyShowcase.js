// client/js/ui/lobbyShowcase.js
// Personaje del lobby en 3D: el uniforme elegido en el equipamiento, con su arma inicial (y la apariencia de la
// armería) en la mano, respirando en su pose de espera. Se gira arrastrando con el ratón.
// Tiene su propio lienzo WebGL transparente sobre el fondo del lobby; solo dibuja mientras el lobby está a la vista
// (a 30 fps como máximo) y libera el personaje anterior al cambiarlo.

import * as THREE from 'three';
import { createVoxelAvatar } from '../player/avatar.js';
import { PLAYER_STATE, MOVE_MODE } from '/shared/mapData.js';

const FRAME_SEC = 1 / 30;
const IDLE_SPIN = 0.0; // rad/s de giro automático (0: quieto hasta que el jugador lo gire)
const BASE_YAW = 1.15; // de frente y un poco de tres cuartos (el modelo mira a +X sin girar)
// Con arma de fuego la pose de apuntado gira el torso: se compensa para que siga mirando a la cámara
const ARMED_YAW = 0.7;
const baseYawFor = (weapon) => (weapon && weapon !== 'fists' ? ARMED_YAW : BASE_YAW);

/** Sombra suave bajo los pies (textura radial generada una vez). */
function createContactShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.25)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 1.0),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.01;
  return mesh;
}

/**
 * @param {{ container: HTMLElement, isVisible: () => boolean }} opts
 */
export function createLobbyShowcase({ container, isVisible }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'lb-showcase-canvas';
  container.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#eaf6ff', '#4a5a3a', 1.6));
  const sun = new THREE.DirectionalLight('#fff1d6', 2.6);
  sun.position.set(2.4, 4.2, 3.2);
  scene.add(sun);
  const rim = new THREE.DirectionalLight('#9fd3ff', 1.4);
  rim.position.set(-2.6, 2.4, -2.8);
  scene.add(rim);
  scene.add(createContactShadow());

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  const turntable = new THREE.Group();
  scene.add(turntable);

  let avatar = null;
  let current = { character: null, weapon: 'fists', skins: null };
  let yaw = BASE_YAW;
  let yawVel = 0;
  let dragging = false;
  let lastX = 0;
  let raf = 0;
  let acc = 0;
  let lastT = 0;

  function resize() {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Encuadre de cuerpo entero: más cerca en pantallas anchas, más lejos si el contenedor es estrecho
    const dist = camera.aspect < 0.75 ? 7.0 : 5.9;
    camera.position.set(0, 1.05, dist);
    camera.lookAt(0, 0.95, 0);
    camera.updateProjectionMatrix();
  }

  function rebuild() {
    if (avatar) {
      avatar.root.removeFromParent();
      avatar.dispose?.();
      avatar = null;
    }
    avatar = createVoxelAvatar('', 0, true, current.skins, current.character || 'auto');
    avatar.setWeapon(current.weapon);
    turntable.add(avatar.root);
    // Unos pasos de animación para que arranque ya en su pose (sin un fotograma en pose T)
    for (let i = 0; i < 40; i++) stepAnimation(0.05);
  }

  function stepAnimation(dt) {
    if (!avatar) return;
    avatar.animate(0, PLAYER_STATE.GROUND, current.weapon, -0.05, MOVE_MODE.IDLE, dt, false, false, false, 0, -1);
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (!isVisible() || document.hidden) {
      lastT = t;
      return;
    }
    const dt = Math.min(0.1, (t - (lastT || t)) / 1000);
    lastT = t;
    acc += dt;
    if (acc < FRAME_SEC) return;
    const step = acc;
    acc = 0;
    if (!dragging) {
      yaw += yawVel * step + IDLE_SPIN * step;
      yawVel *= Math.exp(-4 * step);
    }
    turntable.rotation.y = yaw;
    stepAnimation(step);
    renderer.render(scene, camera);
  }

  // Girar arrastrando (con inercia al soltar)
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    yawVel = 0;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    yaw += dx * 0.012;
    yawVel = dx * 0.6;
  });
  const endDrag = () => {
    dragging = false;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('dblclick', () => {
    yaw = baseYawFor(current.weapon);
    yawVel = 0;
  });

  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(container);
  window.addEventListener('resize', resize);
  resize();

  return {
    /**
     * @param {{ character?: string, weapon?: string, skins?: Record<string, string> }} next
     */
    set(next) {
      const characterChanged = next.character !== undefined && next.character !== current.character;
      const skinsChanged = next.skins !== undefined && next.skins !== current.skins;
      const weaponChanged = next.weapon !== undefined && next.weapon !== current.weapon;
      current = { ...current, ...next };
      if (characterChanged || weaponChanged) {
        yaw = baseYawFor(current.weapon);
        yawVel = 0;
      }
      if (!avatar || characterChanged) rebuild();
      else {
        if (skinsChanged) avatar.setWeaponSkins?.(current.skins);
        avatar.setWeapon(current.weapon);
      }
    },
    start() {
      cancelAnimationFrame(raf);
      lastT = 0;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      cancelAnimationFrame(raf);
    },
    /** Depuración: fija el giro del personaje. */
    setYaw(v) {
      yaw = v;
      yawVel = 0;
    }
  };
}
