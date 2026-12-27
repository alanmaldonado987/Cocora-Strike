// client/js/world/maleconPanorama.js
// Horizonte del Gran Malecón en imagen: en vez de miles de árboles y cajas de edificios fuera del área jugable, una banda de
// planos verticales con una textura pintada (monte costero y, detrás, la ciudad baja de Barranquilla con algunas torres)
// alrededor del mapa, y del otro lado del río la orilla de enfrente. La base se funde con una bruma de costa. Sin choques:
// nada de esto se alcanza (las paredes invisibles están en shared/map/maleconUnified.js).

import * as THREE from 'three';
import { injectRealBand } from './realMalecon.js';

const S = Math.SQRT1_2;
/** Corredor → mundo (cx a lo largo del río, cz del río a la ciudad). */
const c2w = (cx, cz) => [(cx - cz) * S, (cx + cz) * S];

/** Distancia (m) del límite a la banda: lado ciudad, extremos y orilla de enfrente (cz). Alto de cada banda (m). */
export const PANORAMA = Object.freeze({ cityGap: 170, endGap: 240, forestGap: 26, forestHeight: 24, farBankCz: -620, cityHeight: 84, bankHeight: 26 });
/** Metros de banda por cada repetición de la textura. */
const TILE_M = 620;

function texRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Textura 2048×512 (teselable a lo ancho): abajo monte costero tupido; encima, la ciudad (casas de techo rojo y bloques
 * claros, unas torres azuladas) con la bruma subiendo desde la base. `city` false: solo monte (orilla de enfrente).
 */
function paintPanorama(city) {
  const w = 2048;
  const h = 512;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const r = texRng(city ? 9301 : 9302);
  ctx.clearRect(0, 0, w, h);
  const wrap = (x, draw) => {
    draw(x);
    if (x < 80) draw(x + w);
    if (x > w - 80) draw(x - w);
  };
  // Línea del monte (altura en px desde abajo), teselable
  const forestTop = (x) => {
    const u = (x / w) * Math.PI * 2;
    return (city ? 170 : 330) + Math.sin(u * 3 + 0.7) * 14 + Math.sin(u * 11 + 2.1) * 7 + Math.sin(u * 23) * 4;
  };
  if (city) {
    // Ciudad baja: filas de casas y bloques de varios pisos, más claras y pequeñas cuanto más lejos (más arriba)
    const roofs = ['#b5603f', '#a9543a', '#c27050', '#9b4e36'];
    const walls = ['#ece7dc', '#dcd3c2', '#f3f0e8', '#d3c7b3', '#c9cdd1'];
    for (let row = 0; row < 4; row++) {
      const base = h - forestTop(0) * 0.55 - row * 26;
      const fade = 0.1 + row * 0.1;
      for (let x = 0; x < w; x += 10 + r() * 14) {
        const bw = 12 + r() * 22 - row * 2;
        const bh = 16 + r() * 30 - row * 2;
        const tower = r() < 0.09 - row * 0.015;
        const th = tower ? 110 + r() * 130 : bh;
        const y = base - (tower ? th : bh) - (r() - 0.5) * 6;
        const wall = tower ? ['#a9bccc', '#b7c7d4', '#98adbf'][Math.floor(r() * 3)] : walls[Math.floor(r() * walls.length)];
        const roof = r() < 0.75 ? roofs[Math.floor(r() * roofs.length)] : null;
        wrap(x, (px) => {
          ctx.globalAlpha = 1;
          ctx.fillStyle = wall;
          ctx.fillRect(px, y, bw, tower ? th : bh);
          if (tower) {
            ctx.fillStyle = 'rgba(70, 90, 110, 0.35)';
            for (let k = 6; k < th - 4; k += 7) ctx.fillRect(px + 2, y + k, bw - 4, 2);
          } else if (roof) {
            ctx.fillStyle = roof;
            ctx.fillRect(px - 1, y - 4, bw + 2, 5);
          }
          // Bruma de la distancia sobre la fila
          ctx.fillStyle = `rgba(206, 224, 232, ${fade})`;
          ctx.fillRect(px - 1, y - 5, bw + 2, (tower ? th : bh) + 6);
        });
      }
    }
  }
  // Monte costero: copas redondeadas en varias capas (más oscuras abajo) hasta la base
  const greens = ['#2c4f28', '#3a6131', '#4a733a', '#5c8442', '#71974c'];
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 0; i < 1400; i++) {
      const x = r() * w;
      const top = h - forestTop(x) + layer * 34;
      const y = top + r() * (h - top);
      const rad = 7 + r() * (12 + layer * 5);
      const light = 1 - (y - top) / (h - top + 1);
      const green = greens[Math.min(greens.length - 1, Math.floor(light * 3.2 + r() * 1.6))];
      wrap(x, (px) => {
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = green;
        ctx.beginPath();
        ctx.arc(px, y, rad, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    // Palmas sueltas que asoman sobre el monte
    for (let p = 0; p < 26; p++) {
      const x = r() * w;
      const y0 = h - forestTop(x) + 10;
      const ph = 40 + r() * 35;
      wrap(x, (px) => {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#8f8670';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(px, y0);
        ctx.quadraticCurveTo(px + 6, y0 - ph * 0.5, px + 3, y0 - ph);
        ctx.stroke();
        ctx.strokeStyle = '#3e6e33';
        ctx.lineWidth = 4;
        for (let k = 0; k < 7; k++) {
          const a = -Math.PI * (0.05 + (k / 6) * 0.9);
          ctx.beginPath();
          ctx.moveTo(px + 3, y0 - ph);
          ctx.quadraticCurveTo(px + 3 + Math.cos(a) * 14, y0 - ph + Math.sin(a) * 10 - 4, px + 3 + Math.cos(a) * 26, y0 - ph + Math.sin(a) * 6 + 10);
          ctx.stroke();
        }
      });
    }
  }
  // Bruma de costa en la base: la banda se funde con la niebla y el campo
  ctx.globalAlpha = 1;
  const mist = ctx.createLinearGradient(0, h * 0.55, 0, h);
  mist.addColorStop(0, 'rgba(214, 230, 236, 0)');
  mist.addColorStop(1, 'rgba(214, 230, 236, 0.42)');
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = mist;
  ctx.fillRect(0, h * 0.55, w, h * 0.45);
  ctx.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Niebla más suave en la banda (deja ver la silueta a 1 km), siguiendo el color de la del juego. */
function softFog(mat, factor, height) {
  mat.onBeforeCompile = (shader) => {
    injectRealBand(shader, height);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `#ifdef USE_FOG
  float panoFogDepth = vFogDepth * ${factor.toFixed(3)};
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * panoFogDepth * panoFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, panoFogDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`
    );
  };
  mat.customProgramCacheKey = () => `malecon-panorama-${factor}-${height}`;
}

/**
 * Banda de planos por una polilínea del corredor ([cx, cz] ...), de alto `height` y con la textura repetida cada TILE_M.
 * Normales hacia arriba: la luz es la misma en toda la banda (no se oscurece la que queda de espaldas al sol).
 */
function bandGeometry(path, height, baseY) {
  const pos = [];
  const uv = [];
  const idx = [];
  let run = 0;
  path.forEach(([cx, cz], i) => {
    if (i > 0) run += Math.hypot(cx - path[i - 1][0], cz - path[i - 1][1]);
    const [x, z] = c2w(cx, cz);
    pos.push(x, baseY, z, x, baseY + height, z);
    uv.push(run / TILE_M, 0, run / TILE_M, 1);
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.userData.height = height;
  return g;
}

/** Esquinas redondeadas: puntos de un arco de (cx0, cz0) a (cx1, cz1) alrededor de un centro. */
function arc(ccx, ccz, rad, a0, a1, n = 8) {
  return Array.from({ length: n + 1 }, (_, k) => {
    const a = a0 + ((a1 - a0) * k) / n;
    return [ccx + Math.cos(a) * rad, ccz + Math.sin(a) * rad];
  });
}

/** De noche la pintura se apaga como el resto del paisaje (sin ella brillaría con su luz de día). */
export function setMaleconPanoramaNight(group, night) {
  group?.traverse((o) => {
    if (o.isMesh) o.material.color.setScalar(night ? 0.16 : 1);
  });
}

/**
 * Horizonte en imagen alrededor del Gran Malecón unido.
 * @param {THREE.Object3D} root raíz del mapa (marco del mundo)
 * @param {{ cx0: number, cx1: number, czCity: number, riverCz: number[] }} B límites (maleconUnified.unifiedBounds)
 * @param {{ waterY?: number }} [opts]
 * @returns {THREE.Group | null}
 */
export function buildMaleconPanorama(root, B, opts = {}) {
  const cityTex = paintPanorama(true);
  const bankTex = paintPanorama(false);
  if (!cityTex || !bankTex) return null;
  const group = new THREE.Group();
  group.name = 'MaleconPanorama';
  const P = PANORAMA;
  // Lado ciudad y los dos extremos, de la orilla del río a la ciudad, con las esquinas redondeadas
  const czC = B.czCity + P.cityGap;
  const xa = B.cx0 - P.endGap;
  const xb = B.cx1 + P.endGap;
  const R = 120;
  const city = [
    [xa, B.riverCz[0] - 40],
    ...arc(xa + R, czC - R, R, Math.PI, Math.PI / 2),
    ...arc(xb - R, czC - R, R, Math.PI / 2, 0),
    [xb, B.riverCz[1] - 40]
  ];
  const mk = (geo, tex, name) => {
    // Sin luz propia (por las dos caras la de atrás quedaba a oscuras): la pintura ya trae su luz; de noche la oscurece
    // setMaleconPanoramaNight
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, fog: true });
    softFog(mat, 0.62, geo.userData.height);
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = false;
    m.receiveShadow = false;
    m.matrixAutoUpdate = false;
    m.renderOrder = -1;
    group.add(m);
  };
  mk(bandGeometry(city, P.cityHeight, -1), cityTex, 'MaleconPanoramaCity');
  // Monte cercano, justo afuera del límite (solo árboles: la misma textura de la orilla de enfrente), más bajo: da la
  // profundidad entre el borde y la ciudad pintada
  const fa = B.cx0 - P.forestGap;
  const fb = B.cx1 + P.forestGap;
  const czF = B.czCity + P.forestGap;
  const r2 = 40;
  const forest = [
    [fa, B.riverCz[0] + 2],
    ...arc(fa + r2, czF - r2, r2, Math.PI, Math.PI / 2, 4),
    ...arc(fb - r2, czF - r2, r2, Math.PI / 2, 0, 4),
    [fb, B.riverCz[1] + 2]
  ];
  mk(bandGeometry(forest, P.forestHeight, -0.5), bankTex, 'MaleconPanoramaForest');
  // Orilla de enfrente, al otro lado del río, a lo largo de todo el mapa y más allá
  mk(bandGeometry([[xa - 900, P.farBankCz], [xb + 900, P.farBankCz]], P.bankHeight, (opts.waterY ?? -1.38) - 0.5), bankTex, 'MaleconPanoramaFarBank');
  group.matrixAutoUpdate = false;
  root.add(group);
  return group;
}
