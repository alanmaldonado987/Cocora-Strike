// client/js/world/zombiePowerups.js
// Modo Zombie: el modelo de cada potenciador que suelta un zombi (ZOMBIE_POWERUPS, shared/zombieMode.js), hecho por
// código para que se reconozca de lejos qué da: caja de munición con balas, calavera (tiro mortal), dos monedas con «×2»
// (puntos dobles) y tres tacos de dinamita con la mecha encendida. Brillan algo de noche y llevan un aro de su color en
// el suelo. zombieWorld.js los pone, los hace girar y los quita.

import * as THREE from 'three';
import { ZOMBIE_POWERUPS } from '/shared/zombieMode.js';

/** @type {Map<string, import('three').Group>} Un molde por tipo; cada potenciador es un clon (comparte mallas). */
const molds = new Map();
/** @type {{ dispose(): void }[]} */
const owned = [];

/** Material con algo de brillo propio, para que se lea de noche. */
function mat(color, glow = 0.35) {
  const m = new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(glow) });
  owned.push(m);
  return m;
}

function geo(g) {
  owned.push(g);
  return g;
}

function part(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Caja verde de munición con tres balas de latón asomando. */
function ammoBox(g) {
  part(g, geo(new THREE.BoxGeometry(0.62, 0.36, 0.36)), mat('#3f6212', 0.3));
  part(g, geo(new THREE.BoxGeometry(0.66, 0.06, 0.4)), mat('#22c55e', 0.5), 0, 0.2, 0);
  part(g, geo(new THREE.BoxGeometry(0.2, 0.05, 0.02)), mat('#facc15', 0.5), 0, 0.02, 0.19);
  const casing = geo(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 10));
  const tip = geo(new THREE.ConeGeometry(0.045, 0.1, 10));
  const brass = mat('#d4a017', 0.45);
  const lead = mat('#b45309', 0.35);
  for (const x of [-0.13, 0, 0.13]) {
    part(g, casing, brass, x, 0.32, 0);
    part(g, tip, lead, x, 0.47, 0);
  }
}

/** Calavera roja: cráneo, mandíbula y cuencas negras. */
function skull(g) {
  const bone = mat('#ef4444', 0.45);
  const hole = mat('#0a0a0a', 0);
  const head = part(g, geo(new THREE.SphereGeometry(0.3, 18, 14)), bone, 0, 0.12, 0);
  head.scale.set(1, 0.95, 0.95);
  part(g, geo(new THREE.BoxGeometry(0.34, 0.16, 0.26)), bone, 0, -0.14, 0.06);
  const eye = geo(new THREE.SphereGeometry(0.075, 10, 8));
  part(g, eye, hole, -0.11, 0.1, 0.25);
  part(g, eye, hole, 0.11, 0.1, 0.25);
  part(g, geo(new THREE.ConeGeometry(0.04, 0.08, 3)), hole, 0, -0.01, 0.28).rotation.x = Math.PI;
  const tooth = geo(new THREE.BoxGeometry(0.035, 0.06, 0.02));
  for (let i = -2; i <= 2; i++) part(g, tooth, hole, i * 0.06, -0.15, 0.2);
}

/** Cara de una moneda con «×2» pintado. */
function coinFace() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.fillStyle = '#facc15';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#a16207';
  g.lineWidth = 8;
  g.beginPath();
  g.arc(64, 64, 54, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#713f12';
  g.font = '900 62px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('×2', 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  owned.push(tex);
  return tex;
}

/** Dos monedas de oro de pie, la de delante con «×2». */
function doubleCoins(g) {
  const face = new THREE.MeshLambertMaterial({ map: coinFace(), emissive: new THREE.Color('#facc15').multiplyScalar(0.3) });
  owned.push(face);
  const edge = mat('#ca8a04', 0.35);
  const coin = geo(new THREE.CylinderGeometry(0.3, 0.3, 0.07, 28));
  // El cilindro pinta la cara en sus tapas (grupos 1 y 2) y el canto con el material 0
  const mats = [edge, face, face];
  const back = part(g, coin, mats, 0.14, 0.06, -0.08);
  back.rotation.set(Math.PI / 2, 0, 0.25);
  const front = part(g, coin, mats, -0.08, -0.02, 0.06);
  front.rotation.set(Math.PI / 2, 0, -0.15);
}

/** Tres tacos de dinamita atados, con la mecha y su chispa. */
function dynamite(g) {
  const stick = geo(new THREE.CylinderGeometry(0.085, 0.085, 0.6, 12));
  const red = mat('#dc2626', 0.35);
  for (const [x, z] of [[-0.09, 0.05], [0.09, 0.05], [0, -0.1]]) part(g, stick, red, x, 0, z);
  const band = geo(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16));
  const tape = mat('#1c1917', 0.05);
  part(g, band, tape, 0, 0.15, -0.01);
  part(g, band, tape, 0, -0.15, -0.01);
  const fuse = part(g, geo(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 6)), mat('#a8a29e', 0.1), 0.03, 0.4, 0);
  fuse.rotation.z = -0.35;
  const spark = part(g, geo(new THREE.SphereGeometry(0.06, 10, 8)), new THREE.MeshBasicMaterial({ color: '#fde047' }), 0.07, 0.51, 0);
  owned.push(/** @type {any} */ (spark.material));
  spark.userData.spark = true;
}

const BUILDERS = { maxAmmo: ammoBox, instaKill: skull, doublePoints: doubleCoins, nuke: dynamite };

/** Aro de color en el suelo (y relativo al centro del modelo, que flota a 1 m). */
function groundRing(group, color) {
  const ring = new THREE.Mesh(
    geo(new THREE.RingGeometry(0.42, 0.56, 32)),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
  );
  owned.push(/** @type {any} */ (ring.material));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -0.96;
  ring.userData.ring = true;
  group.add(ring);
}

/**
 * Modelo nuevo de un potenciador (clon de su molde). `null` si el tipo no existe.
 * @param {string} type clave de ZOMBIE_POWERUPS
 */
export function createPowerupModel(type) {
  const def = ZOMBIE_POWERUPS[type];
  const build = BUILDERS[type];
  if (!def || !build) return null;
  let mold = molds.get(type);
  if (!mold) {
    mold = new THREE.Group();
    const body = new THREE.Group();
    body.userData.body = true;
    build(body);
    mold.add(body);
    groundRing(mold, def.color);
    molds.set(type, mold);
  }
  return mold.clone();
}

/**
 * Gira el cuerpo, lo hace flotar y late la chispa y el aro.
 * @param {import('three').Object3D} model
 * @param {number} t segundos
 */
export function animatePowerupModel(model, t) {
  const body = model.children[0];
  body.rotation.y = t * 2.4;
  body.position.y = Math.sin(t * 3) * 0.12;
  const pulse = 0.85 + Math.sin(t * 6) * 0.15;
  model.children[1].scale.setScalar(pulse);
  body.traverse((o) => {
    if (o.userData.spark) o.scale.setScalar(0.7 + Math.abs(Math.sin(t * 17)) * 0.6);
  });
}

/** Suelta mallas, materiales y texturas de los moldes (al salir del modo). */
export function disposePowerupModels() {
  for (const d of owned.splice(0)) d.dispose();
  molds.clear();
}
