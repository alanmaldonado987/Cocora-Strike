// client/js/world/ctfFlags.js
// Modo Captura la bandera: las dos banderas y sus bases (shared/ctfMode.js). El servidor dice dónde está cada una
// (`teams.flags` de GAME_STARTED y RESURGENCE_STATE): en su base, caída en el suelo o a la espalda de quien la lleva.
// Aquí solo se dibujan: el asta con su tela del color de la escuadra y un aro en el suelo de cada base.

import * as THREE from 'three';
import { TEAMS } from '/shared/teamMode.js';
import { CTF_CAPTURE_RADIUS } from '/shared/ctfMode.js';

/** Alto del asta (m). */
const POLE_H = 2.7;
/** Ancho y alto de la tela (m), y en cuántos tramos se dobla al ondear. */
const CLOTH_W = 1.15;
const CLOTH_H = 0.7;
const CLOTH_SEGMENTS = 8;
/** A quien la lleva le va a la espalda: más arriba que en el suelo y algo más pequeña, para no taparle la vista. */
const CARRY_LIFT = 0.75;
const CARRY_SCALE = 0.8;
/** Qué tan rápido alcanza su sitio (1/s): quien la lleva se mueve y la bandera lo sigue sin saltos. */
const FOLLOW_RATE = 18;

const _target = new THREE.Vector3();

function buildFlag(color) {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.045, POLE_H, 8),
    new THREE.MeshStandardMaterial({ color: 0xd4d4d8, metalness: 0.6, roughness: 0.4 })
  );
  pole.position.y = POLE_H / 2;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), pole.material);
  tip.position.y = POLE_H;
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(CLOTH_W, CLOTH_H, CLOTH_SEGMENTS, 1),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, side: THREE.DoubleSide, roughness: 0.8 })
  );
  cloth.position.set(CLOTH_W / 2 + 0.04, POLE_H - CLOTH_H / 2 - 0.08, 0);
  group.add(pole, tip, cloth);
  group.userData.cloth = cloth;
  return group;
}

/** Aro en el suelo de la base, del radio en que se entrega la bandera. */
function buildBaseRing(color) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(CTF_CAPTURE_RADIUS - 0.18, CTF_CAPTURE_RADIUS, 48),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 2;
  // Separado del piso: dos planos a menos de 4 cm parpadean vistos de lejos
  ring.material.polygonOffset = true;
  ring.material.polygonOffsetFactor = -2;
  ring.material.polygonOffsetUnits = -2;
  return ring;
}

function waveCloth(cloth, t, strength) {
  const pos = cloth.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    // Más suelta cuanto más lejos del asta
    const along = (pos.getX(i) + CLOTH_W / 2) / CLOTH_W;
    pos.setZ(i, Math.sin(t * 5.2 - along * 5) * 0.11 * along * strength);
  }
  pos.needsUpdate = true;
}

/**
 * @param {{ scene: import('three').Scene }} deps
 */
export function createCtfFlags({ scene }) {
  /** @type {import('three').Group | null} */
  let group = null;
  /** Por escuadra: su dibujo y lo último que dijo el servidor. */
  const flags = {};

  function build() {
    group = new THREE.Group();
    group.name = 'ctfFlags';
    for (const team of ['A', 'B']) {
      const color = new THREE.Color(TEAMS[team].color);
      const mesh = buildFlag(color);
      const ring = buildBaseRing(color);
      group.add(mesh, ring);
      flags[team] = { mesh, ring, state: null, placed: false };
    }
    scene.add(group);
  }

  /** Lo que mandó el servidor (`teams.flags`): dónde está cada bandera y su base. */
  function sync(data) {
    if (!data) return;
    if (!group) build();
    for (const team of ['A', 'B']) {
      const f = flags[team];
      f.state = data[team] || f.state;
      if (f.state?.base) f.ring.position.set(f.state.base.x, f.state.base.y + 0.06, f.state.base.z);
    }
  }

  /**
   * Cada cuadro: la bandera va a su sitio (o a la espalda de quien la lleva) y la tela ondea.
   * @param {number} dt
   * @param {number} time segundos
   * @param {(id: string) => { x: number, y: number, z: number } | null} positionOf dónde se dibuja ese jugador
   * @param {{ x: number, z: number }} eye desde dónde se mira: la tela se pone de frente, nunca de canto
   */
  function update(dt, time, positionOf, eye) {
    if (!group) return;
    for (const team of ['A', 'B']) {
      const f = flags[team];
      const s = f.state;
      if (!s) continue;
      const carrier = s.state === 'carried' ? positionOf(s.carrier) : null;
      if (carrier) _target.set(carrier.x, carrier.y + CARRY_LIFT, carrier.z);
      else _target.set(s.x, s.y, s.z);
      // La primera vez, y cuando vuelve a la base desde lejos, va de una: no cruza el mapa volando
      const jump = !f.placed || (!carrier && f.mesh.position.distanceToSquared(_target) > 36);
      if (jump) f.mesh.position.copy(_target);
      else f.mesh.position.lerp(_target, 1 - Math.exp(-FOLLOW_RATE * dt));
      f.placed = true;
      f.mesh.scale.setScalar(carrier ? CARRY_SCALE : 1);
      // Caída queda ladeada, para distinguirla de lejos de una que está en su base
      f.mesh.rotation.z = s.state === 'dropped' ? 0.5 : 0;
      f.mesh.rotation.y = Math.atan2(eye.x - f.mesh.position.x, eye.z - f.mesh.position.z);
      waveCloth(f.mesh.userData.cloth, time + (team === 'B' ? 1.3 : 0), carrier ? 1.6 : 1);
    }
  }

  /** Dónde se ve ahora la bandera de esa escuadra (para su marca en pantalla), o null. */
  function positionOfFlag(team) {
    const f = flags[team];
    return f?.placed ? f.mesh.position : null;
  }

  function clear() {
    if (!group) return;
    scene.remove(group);
    group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    group = null;
    for (const team of Object.keys(flags)) delete flags[team];
  }

  return { sync, update, clear, positionOfFlag };
}
