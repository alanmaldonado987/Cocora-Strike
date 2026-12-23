// client/js/player/muzzleFlash.js
// Fogonazo realista en la boca del cañón (reemplaza el cono amarillo): un destello en estrella visto de frente y dos
// lenguas de fuego cortas a lo largo del cañón, blanco-anaranjadas y aditivas. Dura un par de fotogramas; quien lo
// muestra le cambia el giro en cada disparo para que nunca se vea igual.
// Texturas, geometrías y materiales se crean una vez y se comparten entre todas las armas.

import * as THREE from 'three';
import { markSharedCocoraResource } from '../world/cocoraAssets.js';

let _res = null;

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Estrella de frente: núcleo blanco, 5 puntas irregulares anaranjadas que se difuminan. */
function starTexture() {
  return canvasTexture(128, 128, (g, S) => {
    const c = S / 2;
    g.globalCompositeOperation = 'lighter';
    const petals = 5;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const len = c * (0.65 + Math.random() * 0.35);
      const grad = g.createLinearGradient(c, c, c + Math.cos(a) * len, c + Math.sin(a) * len);
      grad.addColorStop(0, 'rgba(255,240,200,0.95)');
      grad.addColorStop(0.35, 'rgba(255,170,60,0.7)');
      grad.addColorStop(1, 'rgba(255,90,10,0)');
      g.fillStyle = grad;
      g.beginPath();
      const w = 0.22;
      g.moveTo(c + Math.cos(a - w) * 8, c + Math.sin(a - w) * 8);
      g.lineTo(c + Math.cos(a) * len, c + Math.sin(a) * len);
      g.lineTo(c + Math.cos(a + w) * 8, c + Math.sin(a + w) * 8);
      g.closePath();
      g.fill();
    }
    const core = g.createRadialGradient(c, c, 0, c, c, c * 0.42);
    core.addColorStop(0, 'rgba(255,255,245,1)');
    core.addColorStop(0.4, 'rgba(255,220,150,0.8)');
    core.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, S, S);
  });
}

/** Lengua lateral: llama corta que sale del cañón (de izquierda a derecha en la textura). */
function sideTexture() {
  return canvasTexture(128, 48, (g, W, H) => {
    g.globalCompositeOperation = 'lighter';
    const cy = H / 2;
    for (let k = 0; k < 3; k++) {
      const len = W * (0.55 + Math.random() * 0.45);
      const grad = g.createLinearGradient(0, cy, len, cy);
      grad.addColorStop(0, 'rgba(255,245,215,0.95)');
      grad.addColorStop(0.3, 'rgba(255,175,70,0.65)');
      grad.addColorStop(1, 'rgba(255,90,10,0)');
      g.fillStyle = grad;
      const spread = H * (0.18 + Math.random() * 0.2);
      g.beginPath();
      g.moveTo(0, cy - spread * 0.5);
      g.quadraticCurveTo(len * 0.45, cy - spread, len, cy + (Math.random() - 0.5) * 6);
      g.quadraticCurveTo(len * 0.45, cy + spread, 0, cy + spread * 0.5);
      g.closePath();
      g.fill();
    }
  });
}

function resources() {
  if (_res) return _res;
  const matOpts = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false };
  const starMat = new THREE.MeshBasicMaterial({ ...matOpts, map: starTexture() });
  const sideMat = new THREE.MeshBasicMaterial({ ...matOpts, map: sideTexture(), opacity: 0.9 });
  // Frente: plano perpendicular al cañón (+Z), apenas delante de la boca
  const starGeo = new THREE.PlaneGeometry(0.16, 0.16);
  starGeo.translate(0, 0, 0.012);
  // Laterales: planos a lo largo del cañón, desde la boca hacia delante
  const sideGeo = new THREE.PlaneGeometry(0.2, 0.075);
  sideGeo.rotateY(-Math.PI / 2); // el largo de la textura queda a lo largo de +Z
  sideGeo.translate(0, 0, 0.1);
  for (const r of [starMat, sideMat, starGeo, sideGeo, starMat.map, sideMat.map]) markSharedCocoraResource(r);
  _res = { starMat, sideMat, starGeo, sideGeo };
  return _res;
}

/**
 * Grupo del fogonazo (oculto), para colgar de la boca del cañón (muzzleTip).
 * @param {number} [scale] tamaño relativo (pistola ~0.7, fusil 1, escopeta / ametralladora pesada ~1.3)
 */
export function createMuzzleFlash(scale = 1) {
  const r = resources();
  const flash = new THREE.Group();
  const star = new THREE.Mesh(r.starGeo, r.starMat);
  const sideA = new THREE.Mesh(r.sideGeo, r.sideMat);
  const sideB = new THREE.Mesh(r.sideGeo, r.sideMat);
  sideB.rotation.z = Math.PI / 2; // la segunda lengua cruzada con la primera
  flash.add(star, sideA, sideB);
  flash.scale.setScalar(scale);
  flash.visible = false;
  flash.name = 'muzzleFlash';
  return flash;
}

/** Tamaño del fogonazo por arma. */
export function muzzleFlashScale(slot) {
  switch (slot) {
    case 'pistol':
    case 'smg':
      return 0.7;
    case 'revolver':
      return 0.85;
    case 'burst_pistol':
    case 'rapid_pistol':
      return 0.7;
    case 'shotgun':
    case 'hmg_m2':
    case 'drum_shotgun':
      return 1.35;
    case 'sawed_off':
    case 'heavy_sniper':
      return 1.5;
    case 'sniper':
    case 'lmg_m60':
    case 'battle_rifle':
      return 1.15;
    case 'rocket_launcher':
    case 'javelin':
      return 1.6;
    default:
      return 1;
  }
}

/**
 * Cambia el fogonazo de un arma por el realista (las armas clásicas v1 traen el suyo, un cono amarillo).
 * @param {THREE.Object3D} weapon modelo con userData.muzzleTip (o userData.boreTip, la boca real si no coinciden: M2)
 * @param {string} slot ranura del arma
 */
export function installMuzzleFlash(weapon, slot) {
  const tip = weapon?.userData?.boreTip || weapon?.userData?.muzzleTip;
  if (!tip) return;
  const old = weapon.userData.muzzleFlash;
  if (old) old.removeFromParent();
  const flash = createMuzzleFlash(muzzleFlashScale(slot));
  tip.add(flash);
  weapon.userData.muzzleFlash = flash;
}
