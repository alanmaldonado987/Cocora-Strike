// client/js/world/cocoraVisuals.js
// Mejoras visuales exclusivas del mapa Valle del Cocora (client-only, 0 impacto en semilla 2026 ni física autoritativa):
// 1. Anillo panorámico pintado 360° (CanvasTexture 2048x512 con alphaTest) e impostors ligeros (atlas 1024x512 con
//    alphaTest: 0.5 y alphaToCoverage) para rodear el límite exterior de 640x640 m sin poner ningún árbol 3D pesado fuera del área jugable.
// 2. Texturas PBR procedurales (CanvasTexture 512x512 con par diffuse + bumpMap/roughnessMap) en caché global (0 duplicación
//    en VRAM y generación instantánea sin blur por punto):
//    - Pasto andino (esmeralda/oliva), roca gris-musgosa de cerros y tierra rojiza húmeda con piedras de senderos/vados.
//    - Agua azul-turquesa cristalina con espuma blanca para el Río Quindío (Y = 12,4 m).
//    - Arquitectura paisa/colonial: bahareque/estuco blanco con zócalo colorido, teja de barro roja y madera envejecida + sogas.
//    - Cobertura táctica rugosa/musgosa: mampostería de piedra musgosa, corteza/madera vieja, barriles y cercas.

import * as THREE from 'three';

const _cache = new Map();

/** PRNG rápido y determinista para texturas procedurales. */
function texRng(seed) {
  let a = (seed * 1664525 + 1013904223) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cachedTex(key, build) {
  let t = _cache.get(key);
  if (!t) {
    t = build();
    _cache.set(key, t);
  }
  return t;
}

/**
 * Crea un CanvasTexture teselable (o un DataTexture 1x1 en pruebas de Node sin DOM).
 * @param {number} w
 * @param {number} h
 * @param {(ctx: CanvasRenderingContext2D, w: number, h: number) => void} draw
 * @param {{ srgb?: boolean, repeat?: [number, number], clampY?: boolean }} [opts]
 */
function makeProceduralTex(w, h, draw, { srgb = true, repeat = [1, 1], clampY = false } = {}) {
  if (typeof document === 'undefined') {
    const dt = new THREE.DataTexture(new Uint8Array([180, 180, 180, 255]), 1, 1, THREE.RGBAFormat);
    dt.wrapS = THREE.RepeatWrapping;
    dt.wrapT = clampY ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    dt.repeat.set(repeat[0], repeat[1]);
    dt.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    dt.needsUpdate = true;
    return dt;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = clampY ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Pinta una palma de cera estilizada (tronco claro curvo + penacho radial de frondas) en un contexto 2D. */
function paintWaxPalmSilhouette(ctx, x, baseY, height, lean, trunkCol, crownCol, highlightCol, r) {
  const topX = x + lean * height;
  const topY = baseY - height;
  ctx.strokeStyle = trunkCol;
  ctx.lineWidth = Math.max(1.2, height * 0.028);
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.quadraticCurveTo(x + lean * height * 0.42, baseY - height * 0.52, topX, topY);
  ctx.stroke();

  const fronds = 9;
  const rad = height * 0.19;
  for (let i = 0; i < fronds; i++) {
    const ang = -Math.PI * 1.12 + (i / (fronds - 1)) * Math.PI * 1.24 + (r() - 0.5) * 0.12;
    const fx = topX + Math.cos(ang) * rad;
    const fy = topY + Math.sin(ang) * rad * 0.78 + rad * 0.22;
    ctx.strokeStyle = i % 3 === 0 ? highlightCol : crownCol;
    ctx.lineWidth = Math.max(1.3, height * 0.036);
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo((topX + fx) * 0.5, Math.min(topY, fy) - rad * 0.18, fx, fy);
    ctx.stroke();
  }
}

/**
 * 1A. Textura panorámica 360° de los Andes del Quindío (2048x512, alphaTest recortado en la cumbre):
 * cordilleras escalonadas en verde-azulado atmosférico, escarpes rocosos, dosel de bosque de niebla, siluetas de
 * palmas de cera y bruma blanca-azulada en la base para fundirse con FogExp2.
 */
export function getCocoraPanoramaTexture() {
  return cachedTex('cocora_panorama_2048x512', () =>
    makeProceduralTex(
      2048,
      512,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        const r = texRng(202601);

        // 3 planos de cordillera con perspectiva atmosférica (lejano azulado -> medio -> cercano bosque andino)
        const layers = [
          { base: 0.3, amp1: 0.1, amp2: 0.05, f1: 3, f2: 7, phase: 0.4, topCol: '#7f9ea6', botCol: '#8fb0ac', shade: '#6f8f98', rockCol: 'rgba(168,164,156,0.5)', palms: 20, palmScale: 0.04 },
          { base: 0.47, amp1: 0.08, amp2: 0.045, f1: 4, f2: 11, phase: 1.9, topCol: '#587f62', botCol: '#729a6c', shade: '#4a6f56', rockCol: 'rgba(158,152,142,0.6)', palms: 60, palmScale: 0.055 },
          { base: 0.63, amp1: 0.06, amp2: 0.035, f1: 5, f2: 13, phase: 3.5, topCol: '#3f703c', botCol: '#5c8a44', shade: '#335f35', rockCol: 'rgba(150,143,132,0.66)', palms: 90, palmScale: 0.07 }
        ];

        for (let li = 0; li < layers.length; li++) {
          const L = layers[li];
          const ridgeY = (x) => {
            const u = (x / w) * Math.PI * 2;
            return (
              h *
              (L.base -
                Math.sin(u * L.f1 + L.phase) * L.amp1 -
                Math.cos(u * L.f2 - L.phase * 0.7) * L.amp2 -
                Math.sin(u * (L.f1 + L.f2) + 1.1) * 0.022)
            );
          };

          const grad = ctx.createLinearGradient(0, h * 0.2, 0, h);
          grad.addColorStop(0, L.topCol);
          grad.addColorStop(0.72, L.botCol);
          grad.addColorStop(1, '#a6cbe4');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(0, h);
          for (let x = 0; x <= w; x += 8) ctx.lineTo(x, ridgeY(x));
          ctx.lineTo(w, h);
          ctx.closePath();
          ctx.fill();

          // Dosel del bosque en toda la ladera: copas pequeñas, más oscuras abajo de cada una
          for (let k = 0; k < 5200; k++) {
            const cx = r() * w;
            const cy = ridgeY(cx) + 6 + r() * h * 0.36;
            const cr = 1.6 + r() * (2 + li * 1.4);
            ctx.globalAlpha = 0.5;
            ctx.fillStyle = k % 3 === 0 ? L.botCol : k % 3 === 1 ? L.topCol : L.shade;
            ctx.beginPath();
            ctx.arc(cx, cy, cr, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;

          // Afloramientos y estrías de roca gris-musgosa en las crestas empinadas
          ctx.fillStyle = L.rockCol;
          for (let k = 0; k < 34; k++) {
            const rx = r() * w;
            const ry = ridgeY(rx) + 8 + r() * 38;
            const rw = 22 + r() * 54;
            const rh = 14 + r() * 34;
            ctx.beginPath();
            ctx.moveTo(rx - rw * 0.5, ry + rh);
            ctx.lineTo(rx - rw * 0.22, ry);
            ctx.lineTo(rx + rw * 0.18, ry + rh * 0.16);
            ctx.lineTo(rx + rw * 0.5, ry + rh * 0.88);
            ctx.closePath();
            ctx.fill();
          }

          // Copas redondeadas de bosque de niebla sobre la cresta
          for (let c = 0; c < 420; c++) {
            const cx = ((c + r() * 0.8) / 420) * w;
            const cy = ridgeY(cx) + 4 + r() * 26;
            const cr = 3 + r() * (4 + li * 2);
            ctx.fillStyle = c % 3 === 0 ? L.topCol : L.botCol;
            ctx.beginPath();
            ctx.arc(cx, cy, cr, 0, Math.PI * 2);
            ctx.fill();
          }

          // Siluetas esbeltas de palmas de cera emergiendo sobre el bosque andino
          const trunkC = li === 0 ? '#8ba6ac' : li === 1 ? '#84a184' : '#86a06c';
          const crownC = li === 0 ? '#5c8594' : li === 1 ? '#3f6e62' : '#2d5c3f';
          const highC = li === 0 ? '#789eab' : li === 1 ? '#578979' : '#467c52';
          for (let p = 0; p < L.palms; p++) {
            const px = r() * w;
            const py = ridgeY(px) + 6 + r() * 34;
            const ph = h * L.palmScale * (0.72 + r() * 0.55);
            paintWaxPalmSilhouette(ctx, px, py, ph, (r() - 0.5) * 0.22, trunkC, crownC, highC, r);
          }
        }

        // Bancos suaves de niebla andina en la falda inferior para fundir con el terreno exterior y FogExp2
        const mist = ctx.createLinearGradient(0, h * 0.7, 0, h);
        mist.addColorStop(0, 'rgba(166, 203, 228, 0)');
        mist.addColorStop(0.58, 'rgba(166, 203, 228, 0.55)');
        mist.addColorStop(1, 'rgba(166, 203, 228, 0.97)');
        ctx.fillStyle = mist;
        ctx.fillRect(0, h * 0.7, w, h * 0.3);
      },
      { srgb: true, repeat: [1, 1], clampY: true }
    )
  );
}

/** Copa frondosa: racimos de hojas sueltas, sombra abajo y sol arriba. */
function paintCanopy(ctx, cx, cy, rx, ry, tones, r) {
  for (let i = 0; i < 260; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r());
    const x = cx + Math.cos(a) * d * rx;
    const y = cy + Math.sin(a) * d * ry;
    const light = 0.5 - (y - cy) / (2 * ry) + (r() - 0.5) * 0.5;
    ctx.fillStyle = tones[Math.max(0, Math.min(tones.length - 1, Math.floor(light * tones.length)))];
    const s = rx * (0.07 + r() * 0.09);
    ctx.beginPath();
    ctx.ellipse(x, y, s * 1.3, s * 0.8, a, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Celdas del atlas de vegetación exterior: [u0, v0, u1, v1]. */
export const IMPOSTOR_CELLS = Object.freeze({
  palms: Object.freeze([Object.freeze([0, 0, 0.25, 1]), Object.freeze([0.25, 0, 0.5, 1])]),
  forest: Object.freeze([Object.freeze([0.5, 0.5, 1, 1]), Object.freeze([0.5, 0, 1, 0.5])])
});

/**
 * 1B. Atlas 1024x512 (alphaTest: 0.5 + alphaToCoverage) de impostors pintados de vegetación exterior: 2 celdas verticales de
 * palmas de cera (256x512) y 2 apaisadas de bosque de niebla (512x256), para las laderas de fuera de los 640x640 m.
 */
export function getCocoraForestImpostorTexture() {
  return cachedTex('cocora_impostor_atlas_1024', () =>
    makeProceduralTex(
      1024,
      512,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        const r = texRng(202602);
        const cold = ['#24472c', '#2f5c34', '#3d713c', '#4f8745', '#6a9d52'];
        const warm = ['#2c4a26', '#3d6630', '#527f3a', '#6c9745', '#8bb057'];
        const cell = (x, y, cw, ch, draw) => {
          ctx.save();
          ctx.beginPath();
          ctx.rect(x + 2, y + 2, cw - 4, ch - 4);
          ctx.clip();
          ctx.translate(x, y);
          draw();
          ctx.restore();
        };
        for (let v = 0; v < 2; v++) {
          cell(v * 256, 0, 256, 512, () => {
            const heights = v === 0 ? [430, 350, 390] : [400, 440];
            heights.forEach((ph, i) => {
              const px = 128 + (i - (heights.length - 1) / 2) * 62;
              paintWaxPalmSilhouette(ctx, px, 506, ph, (r() - 0.5) * 0.12, '#d6d8c6', '#3a7a3c', '#6aa64e', r);
            });
            for (let b = 0; b < 4; b++) paintCanopy(ctx, 44 + b * 56, 470 - r() * 14, 42, 34, b % 2 ? warm : cold, r);
          });
          cell(512, v * 256, 512, 256, () => {
            for (let t = 0; t < 7; t++) {
              const tx = 46 + t * 70 + (r() - 0.5) * 20;
              const top = 74 + r() * 46;
              ctx.strokeStyle = '#4b3a28';
              ctx.lineWidth = 7;
              ctx.beginPath();
              ctx.moveTo(tx, 252);
              ctx.lineTo(tx + (r() - 0.5) * 16, top + 30);
              ctx.stroke();
              paintCanopy(ctx, Math.max(58, Math.min(454, tx)), top + 26, 52 + r() * 12, 44 + r() * 10, (t + v) % 2 ? warm : cold, r);
            }
            for (let b = 0; b < 8; b++) paintCanopy(ctx, 40 + b * 62, 216 + r() * 10, 48, 34, b % 2 ? cold : warm, r);
          });
        }
      },
      { srgb: true, repeat: [1, 1], clampY: true }
    )
  );
}

/**
 * 1C. Detalle 512x512 de las laderas exteriores (datos, no color): R = dosel de bosque, G = roca estratificada. Media ~0,5.
 */
export function getCocoraHillsideTexture() {
  return cachedTex('cocora_hillside_512', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      const r = texRng(202603);
      ctx.fillStyle = 'rgb(96,120,0)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      // Roca: capas horizontales onduladas (canal G)
      for (let k = 0; k < 60; k++) {
        const y = r() * h;
        const amp = 3 + r() * 8;
        const ph = r() * 6;
        ctx.strokeStyle = `rgba(0,${60 + Math.floor(r() * 90)},0,0.55)`;
        ctx.lineWidth = 1.5 + r() * 6;
        for (const dy of [-h, 0, h]) {
          ctx.beginPath();
          for (let x = 0; x <= w; x += 16) ctx.lineTo(x, y + dy + Math.sin((x / w) * Math.PI * 4 + ph) * amp);
          ctx.stroke();
        }
      }
      // Bosque: copas con su borde iluminado (canal R)
      for (let i = 0; i < 1100; i++) {
        const x = r() * w;
        const y = r() * h;
        const s = 7 + r() * 13;
        for (const dx of [0, x < 20 ? w : x > w - 20 ? -w : 0]) {
          for (const dy of [0, y < 20 ? h : y > h - 20 ? -h : 0]) {
            ctx.globalCompositeOperation = 'multiply';
            ctx.fillStyle = 'rgb(120,255,255)';
            ctx.beginPath();
            ctx.arc(x + dx + 2, y + dy + 3, s, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = `rgb(${60 + Math.floor(r() * 70)},0,0)`;
            ctx.beginPath();
            ctx.arc(x + dx - 1, y + dy - 2, s * 0.78, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }, { srgb: false, repeat: [1, 1] })
  );
}

/** 1D. Banco de niebla: mancha blanca de bordes difusos. */
export function getCocoraMistTexture() {
  return cachedTex('cocora_mist_256', () =>
    makeProceduralTex(256, 128, (ctx, w, h) => {
      const r = texRng(202604);
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < 34; i++) {
        const d = r() * 2 - 1;
        const rad = (16 + r() * 22) * (1 - Math.abs(d) * 0.45);
        const x = w / 2 + d * (w / 2 - 34);
        const y = h / 2 + (r() - 0.5) * 34 * (1 - Math.abs(d) * 0.6);
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, 'rgba(255,255,255,0.2)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
    }, { srgb: true, repeat: [1, 1], clampY: true })
  );
}

/**
 * 2A. Textura PBR procedural 512x512 de tierra rojiza húmeda con piedras (senderos de montaña y bordes de vados).
 */
export function getCocoraRedTrailPbr() {
  const map = cachedTex('cocora_red_trail_512_d', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#8f5236';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(3101);
      for (let i = 0; i < 1600; i++) {
        ctx.fillStyle = i % 3 === 0 ? '#743e27' : i % 3 === 1 ? '#a86646' : '#633522';
        ctx.globalAlpha = 0.22 + r() * 0.28;
        ctx.fillRect(r() * w, r() * h, 3 + r() * 10, 3 + r() * 8);
      }
      // Cantos y gravilla incrustados en el barro húmedo
      const stoneCols = ['#7e8280', '#969892', '#646866', '#afa89c'];
      for (let s = 0; s < 220; s++) {
        const sx = r() * w;
        const sy = r() * h;
        const sr = 2.2 + r() * 5.8;
        ctx.globalAlpha = 0.82;
        ctx.fillStyle = stoneCols[s % stoneCols.length];
        for (const dx of [0, sx < 12 ? w : sx > w - 12 ? -w : 0]) {
          ctx.beginPath();
          ctx.ellipse(sx + dx, sy, sr * 1.2, sr * 0.85, r() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }, { srgb: true, repeat: [1, 1] })
  );
  const bumpRough = cachedTex('cocora_red_trail_512_br', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      // Gris medio = barro húmedo (rugosidad moderada ~0.62); piedras claras = relieve alto y más rugoso
      ctx.fillStyle = '#8c8c8c';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(3101);
      for (let i = 0; i < 1400; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#6e6e6e' : '#adadad';
        ctx.globalAlpha = 0.28;
        ctx.fillRect(r() * w, r() * h, 4 + r() * 10, 4 + r() * 8);
      }
      for (let s = 0; s < 220; s++) {
        const sx = r() * w;
        const sy = r() * h;
        const sr = 2.2 + r() * 5.8;
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = '#dcdcdc';
        ctx.beginPath();
        ctx.ellipse(sx, sy, sr * 1.2, sr * 0.85, r() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }, { srgb: false, repeat: [1, 1] })
  );
  return { map, bumpRough };
}

/**
 * 2B. Textura PBR procedural 512x512 de pasto andino (variación esmeralda/oliva) para detalle macro y respaldo PBR.
 */
export function getCocoraAndeanGrassPbr() {
  const map = cachedTex('cocora_grass_512_d', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#4a8a3a';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(3102);
      const cols = ['#3c7a34', '#5c8f36', '#699438', '#33692f', '#539441'];
      for (let i = 0; i < 2600; i++) {
        ctx.fillStyle = cols[i % cols.length];
        ctx.globalAlpha = 0.26 + r() * 0.3;
        const x = r() * w;
        const y = r() * h;
        ctx.fillRect(x, y, 2 + r() * 5, 5 + r() * 11);
      }
      ctx.globalAlpha = 1;
    }, { srgb: true, repeat: [1, 1] })
  );
  const bumpRough = cachedTex('cocora_grass_512_br', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#c4c4c4';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(3102);
      for (let i = 0; i < 2400; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#9e9e9e' : '#e4e4e4';
        ctx.globalAlpha = 0.32;
        ctx.fillRect(r() * w, r() * h, 2 + r() * 4, 5 + r() * 10);
      }
      ctx.globalAlpha = 1;
    }, { srgb: false, repeat: [1, 1] })
  );
  return { map, bumpRough };
}

/** Bandas de espuma sinuosas a lo largo de la corriente; cierran en Y y en X (teselables). */
function drawFoamBands(ctx, w, h, seed, count, style) {
  const r = texRng(seed);
  for (let i = 0; i < count; i++) {
    const x0 = r() * w;
    const y0 = r() * h;
    const len = h * (0.16 + r() * 0.4);
    const amp = 8 + r() * 26;
    const ph = r() * Math.PI * 2;
    const wide = 2 + r() * 9;
    ctx.fillStyle = style(i, r());
    for (const dx of [-w, 0, w]) {
      for (const dy of [0, -h]) {
        ctx.beginPath();
        const side = (s) => {
          for (let k = 0; k <= 14; k++) {
            const t = (s > 0 ? k : 14 - k) / 14;
            const thick = Math.sin(Math.PI * t) ** 0.7 * wide * (0.7 + 0.3 * Math.sin(t * 19 + ph));
            ctx.lineTo(x0 + dx + Math.sin(t * 5 + ph) * amp + s * thick, y0 + dy + t * len);
          }
        };
        side(1);
        side(-1);
        ctx.fill();
      }
    }
  }
}

/**
 * 2C. Agua azul-turquesa cristalina (512x512) con bandas orgánicas de espuma blanca y su bump/roughness para el Río Quindío.
 * Una tesela cubre el ancho del río y unos 12 m de largo: las bandas se leen a 80-180 m.
 */
export function getCocoraRiverPbr() {
  const repeat = /** @type {[number, number]} */ ([1, 1.6]);
  const map = cachedTex('cocora_river_512_d', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#b9eeee';
      ctx.fillRect(0, 0, w, h);
      drawFoamBands(ctx, w, h, 7720, 46, (i) => (i % 2 ? 'rgba(52, 150, 172, 0.16)' : 'rgba(225, 255, 252, 0.16)'));
      drawFoamBands(ctx, w, h, 7719, 54, (_, k) => `rgba(255, 255, 255, ${0.3 + k * 0.5})`);
    }, { srgb: true, repeat })
  );
  const bumpRough = cachedTex('cocora_river_512_br', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      // Oscuro = espejo de agua liso (baja rugosidad); claro = espuma turbulenta rugosa y elevada (mismas bandas)
      ctx.fillStyle = '#262626';
      ctx.fillRect(0, 0, w, h);
      drawFoamBands(ctx, w, h, 7719, 54, (_, k) => `rgba(225, 225, 225, ${0.3 + k * 0.45})`);
    }, { srgb: false, repeat })
  );
  return { map, bumpRough };
}

/** 2C-bis. Espuma alrededor de las rocas del río: corona blanca deshilachada con transparencia. */
export function getCocoraFoamTexture() {
  return cachedTex('cocora_foam_ring_256', () =>
    makeProceduralTex(256, 256, (ctx, w, h) => {
      const r = texRng(7730);
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) {
        const a = r() * Math.PI * 2;
        const lobe = 1 + 0.16 * Math.sin(a * 3 + 1) + 0.1 * Math.sin(a * 7);
        const d = (54 + Math.abs(r() + r() - 1) * 58) * lobe;
        const fade = Math.max(0, 1 - Math.max(0, d - 62) / 58);
        const s = 3 + r() * 10 * fade;
        const x = w / 2 + Math.cos(a) * d;
        const y = h / 2 + Math.sin(a) * d;
        const g = ctx.createRadialGradient(x, y, 0, x, y, s);
        g.addColorStop(0, `rgba(255,255,255,${0.65 * fade})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - s, y - s, s * 2, s * 2);
      }
    }, { srgb: true, repeat: [1, 1], clampY: true })
  );
}

/** 2C-ter. Mar abierto (seaPlane.js): vetas rectas claras, la textura que ya tenía el agua antes de separar la del río. */
export function getOpenWaterTexture() {
  return cachedTex('open_water_512', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#c8f5f3');
      grad.addColorStop(0.14, '#7ee0df');
      grad.addColorStop(0.5, '#59ccd8');
      grad.addColorStop(0.86, '#7ee0df');
      grad.addColorStop(1, '#c8f5f3');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Franjas de espuma blanca en ambas orillas
      ctx.fillStyle = 'rgba(246, 253, 255, 0.78)';
      ctx.fillRect(0, 0, 20, h);
      ctx.fillRect(w - 20, 0, 20, h);

      const r = texRng(7719);
      // Vetas cristalinas turquesas oscuras y filamentos de espuma blanca de rápidos de montaña
      for (let i = 0; i < 480; i++) {
        const isFoam = r() > 0.32;
        ctx.fillStyle = isFoam ? 'rgba(244, 253, 255, 0.46)' : 'rgba(11, 78, 98, 0.24)';
        const x = r() * w;
        const y = r() * h;
        const rw = isFoam ? 2 + r() * 5.5 : 4 + r() * 9;
        const rh = 24 + r() * 88;
        for (const dy of [0, y + rh > h ? -h : 0]) {
          ctx.fillRect(x, y + dy, rw, rh);
        }
      }
      // Crestas transversales de espuma en rápidos
      ctx.strokeStyle = 'rgba(250, 254, 255, 0.44)';
      for (let k = 0; k < 26; k++) {
        const y0 = r() * h;
        const x0 = 24 + r() * (w - 140);
        const span = 42 + r() * 96;
        ctx.lineWidth = 2 + r() * 3.5;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(x0 + span * 0.5, y0 + 10 + r() * 14, x0 + span, y0 + (r() - 0.5) * 6);
        ctx.stroke();
      }
    }, { srgb: true, repeat: [2, 28] })
  );
}

/**
 * 2D. Arquitectura Paisa / Colonial (512x512):
 * - bahareque: estuco blanco encalado con relieve de llana y franja inferior de zócalo colorido tradicional.
 * - clayRoof: teja de barro roja artesanal con ondas marcadas y pátina andina.
 * - bridgeWoodRope: tablones de madera envejecida con vetas profundas y amarres de soga trenzada en los bordes.
 */
export function getCocoraBaharequePbr(zocaloColor = '#1f6f54', withZocalo = false) {
  const key = `cocora_bahareque_512_${withZocalo ? zocaloColor : 'plain'}`;
  const map = cachedTex(`${key}_d`, () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#f6f2e9';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(5101);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#eae3d5' : '#fdfbf6';
        ctx.globalAlpha = 0.25;
        ctx.fillRect(r() * w, r() * h, 6 + r() * 18, 4 + r() * 12);
      }
      ctx.globalAlpha = 1;
      // Hiladas suaves de esterilla de guadua / tapia bajo la cal
      for (let y = 16; y < h; y += 32) {
        ctx.strokeStyle = 'rgba(182, 172, 155, 0.22)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y + (r() - 0.5) * 2);
        ctx.stroke();
      }
      if (withZocalo) {
        const zY = Math.round(h * 0.68);
        ctx.fillStyle = zocaloColor;
        ctx.fillRect(0, zY, w, h - zY);
        ctx.fillStyle = '#e8b931';
        ctx.fillRect(0, zY - 5, w, 6);
      }
    }, { srgb: true, repeat: [1, 1] })
  );
  const bumpRough = cachedTex('cocora_bahareque_512_br', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#bcbcbc';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(5101);
      for (let i = 0; i < 1100; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#9c9c9c' : '#dadada';
        ctx.globalAlpha = 0.3;
        ctx.fillRect(r() * w, r() * h, 5 + r() * 16, 4 + r() * 10);
      }
      ctx.globalAlpha = 1;
      for (let y = 16; y < h; y += 32) {
        ctx.fillStyle = '#848484';
        ctx.fillRect(0, y, w, 2);
      }
    }, { srgb: false, repeat: [1, 1] })
  );
  return { map, bumpRough };
}

export function getCocoraClayRoofPbr() {
  const map = cachedTex('cocora_clay_roof_512_d', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#b94e2c';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(5102);
      const cols = 12;
      const rows = 8;
      const cw = w / cols;
      const ch = h / rows;
      for (let ry = 0; ry < rows; ry++) {
        for (let cx = 0; cx < cols; cx++) {
          const x0 = cx * cw;
          const y0 = ry * ch;
          const g = ctx.createLinearGradient(x0, y0, x0 + cw, y0);
          const warm = ry % 2 === 0 ? '#cb5b36' : '#bd512e';
          g.addColorStop(0, '#7a2f19');
          g.addColorStop(0.28, warm);
          g.addColorStop(0.55, '#df744b');
          g.addColorStop(0.84, '#a64324');
          g.addColorStop(1, '#6d2915');
          ctx.fillStyle = g;
          ctx.fillRect(x0, y0, cw + 0.5, ch + 0.5);
          // Solape inferior de cada teja de barro
          ctx.fillStyle = 'rgba(54, 18, 9, 0.36)';
          ctx.fillRect(x0, y0 + ch - 5, cw, 5);
          if (r() > 0.72) {
            ctx.fillStyle = 'rgba(84, 118, 58, 0.22)';
            ctx.fillRect(x0 + 4, y0 + 4, cw - 8, 8 + r() * 12);
          }
        }
      }
    }, { srgb: true, repeat: [2, 2] })
  );
  const bumpRough = cachedTex('cocora_clay_roof_512_br', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      const cols = 12;
      const rows = 8;
      const cw = w / cols;
      const ch = h / rows;
      for (let ry = 0; ry < rows; ry++) {
        for (let cx = 0; cx < cols; cx++) {
          const x0 = cx * cw;
          const y0 = ry * ch;
          const g = ctx.createLinearGradient(x0, y0, x0 + cw, y0);
          g.addColorStop(0, '#4a4a4a');
          g.addColorStop(0.5, '#efefef');
          g.addColorStop(1, '#424242');
          ctx.fillStyle = g;
          ctx.fillRect(x0, y0, cw + 0.5, ch + 0.5);
          ctx.fillStyle = '#2e2e2e';
          ctx.fillRect(x0, y0 + ch - 5, cw, 5);
        }
      }
    }, { srgb: false, repeat: [2, 2] })
  );
  return { map, bumpRough };
}

export function getCocoraAgedWoodRopePbr() {
  const map = cachedTex('cocora_aged_wood_rope_512_d', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#7b5333';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(5103);
      const planks = 6;
      const ph = h / planks;
      for (let p = 0; p < planks; p++) {
        const y0 = p * ph;
        ctx.fillStyle = p % 2 === 0 ? '#845937' : '#714b2d';
        ctx.fillRect(0, y0, w, ph - 3);
        ctx.fillStyle = '#382213';
        ctx.fillRect(0, y0 + ph - 3, w, 3);
        // Vetas longitudinales de madera envejecida y musgo húmedo en juntas
        for (let v = 0; v < 46; v++) {
          ctx.strokeStyle = v % 3 === 0 ? 'rgba(48, 28, 14, 0.36)' : 'rgba(176, 134, 92, 0.24)';
          ctx.lineWidth = 1 + r() * 2.2;
          const vy = y0 + 4 + r() * (ph - 10);
          ctx.beginPath();
          ctx.moveTo(0, vy);
          ctx.quadraticCurveTo(w * 0.5, vy + (r() - 0.5) * 8, w, vy);
          ctx.stroke();
        }
        if (p % 2 === 0) {
          ctx.fillStyle = 'rgba(84, 122, 56, 0.18)';
          ctx.fillRect(r() * (w - 120), y0 + ph - 12, 70 + r() * 80, 9);
        }
      }
      // Amarres trenzados de soga de fique en los costados de los tablones
      for (const rx of [22, w - 38]) {
        ctx.fillStyle = '#bfa06a';
        ctx.fillRect(rx, 0, 16, h);
        ctx.strokeStyle = '#755c34';
        ctx.lineWidth = 2.2;
        for (let y = -16; y < h + 16; y += 12) {
          ctx.beginPath();
          ctx.moveTo(rx, y);
          ctx.lineTo(rx + 16, y + 10);
          ctx.stroke();
        }
      }
    }, { srgb: true, repeat: [1.4, 1.4] })
  );
  const bumpRough = cachedTex('cocora_aged_wood_rope_512_br', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#b5b5b5';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(5103);
      const planks = 6;
      const ph = h / planks;
      for (let p = 0; p < planks; p++) {
        const y0 = p * ph;
        ctx.fillStyle = '#242424';
        ctx.fillRect(0, y0 + ph - 4, w, 4);
        for (let v = 0; v < 46; v++) {
          ctx.strokeStyle = v % 2 === 0 ? '#686868' : '#dcdcdc';
          ctx.lineWidth = 1.2 + r() * 2;
          const vy = y0 + 4 + r() * (ph - 10);
          ctx.beginPath();
          ctx.moveTo(0, vy);
          ctx.quadraticCurveTo(w * 0.5, vy + (r() - 0.5) * 8, w, vy);
          ctx.stroke();
        }
      }
      for (const rx of [22, w - 38]) {
        ctx.fillStyle = '#e6e6e6';
        ctx.fillRect(rx, 0, 16, h);
        ctx.strokeStyle = '#4c4c4c';
        ctx.lineWidth = 2.4;
        for (let y = -16; y < h + 16; y += 12) {
          ctx.beginPath();
          ctx.moveTo(rx, y);
          ctx.lineTo(rx + 16, y + 10);
          ctx.stroke();
        }
      }
    }, { srgb: false, repeat: [1.4, 1.4] })
  );
  return { map, bumpRough };
}

/**
 * 3. Coberturas tácticas rugosas y musgosas (512x512):
 * - mossyStoneWall: mampostería rústica de piedra andina con juntas profundas y musgo verde en las caras superiores.
 * - mossyRoughWood: madera rústica / corteza rugosa con liquen y musgo para cercas (72), barriles (52), carretas y troncos (46).
 */
/** Piedras irregulares encajadas (Voronoi teselable): por píxel, distancia a la junta, piedra y altura dentro de ella. */
function stoneField(w, h) {
  const r = texRng(6101);
  const NX = 5;
  const NY = 7;
  const pts = Array.from({ length: NX * NY }, (_, i) => ({ x: ((i % NX) + (Math.floor(i / NX) % 2) * 0.5 + 0.2 + r() * 0.6) / NX, y: (Math.floor(i / NX) + 0.2 + r() * 0.6) / NY, tone: r(), moss: r() }));
  const gap = new Float32Array(w * h);
  const id = new Uint8Array(w * h);
  const rise = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const wob = Math.sin(x * 0.09 + y * 0.05) * 0.004 + Math.sin(y * 0.13 - x * 0.04) * 0.004;
      const u = x / w + wob;
      const v = y / h - wob;
      let d1 = 9, d2 = 9, best = 0, up = 0;
      for (let i = 0; i < pts.length; i++) {
        let dx = Math.abs(u - pts[i].x) % 1;
        if (dx > 0.5) dx = 1 - dx;
        let dy = v - pts[i].y;
        dy -= Math.round(dy);
        const d = (dx * NX * 0.82) ** 2 + (dy * NY) ** 2;
        if (d < d1) { d2 = d1; d1 = d; best = i; up = -dy * NY; } else if (d < d2) d2 = d;
      }
      const k = y * w + x;
      gap[k] = Math.sqrt(d2) - Math.sqrt(d1);
      id[k] = best;
      rise[k] = up;
    }
  }
  return { gap, id, rise, pts };
}
let _stoneField = null;

export function getCocoraMossyStoneWallPbr() {
  const paint = (pixel) => (ctx, w, h) => {
    _stoneField ??= stoneField(w, h);
    const { gap, id, rise, pts } = _stoneField;
    const img = ctx.createImageData(w, h);
    const r = texRng(6105);
    for (let k = 0; k < w * h; k++) {
      const [cr, cg, cb] = pixel(Math.min(1, gap[k] / 0.16), pts[id[k]], rise[k], r());
      img.data[k * 4] = cr;
      img.data[k * 4 + 1] = cg;
      img.data[k * 4 + 2] = cb;
      img.data[k * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  };
  const map = cachedTex('cocora_mossy_stone_512_d', () =>
    makeProceduralTex(512, 512, paint((edge, p, up, n) => {
      const body = 0.36 + 0.64 * edge;
      const lum = (186 + p.tone * 46 + up * 26 + (n - 0.5) * 26) * body;
      // Musgo y liquen: en las juntas y en el borde de arriba de cada piedra
      const moss = Math.min(0.75, Math.max(0, (up - 0.12) * 1.5) * p.moss * 1.4 + (1 - edge) * 0.4);
      return [lum * 1.02 * (1 - moss) + 88 * moss * body, lum * 0.98 * (1 - moss) + 122 * moss * body, lum * 0.9 * (1 - moss) + 52 * moss * body];
    }), { srgb: true, repeat: [1, 1] })
  );
  const bumpRough = cachedTex('cocora_mossy_stone_512_br', () =>
    makeProceduralTex(512, 512, paint((edge, p, up, n) => {
      const v = 26 + 170 * edge ** 0.6 + p.tone * 34 + (n - 0.5) * 40;
      return [v, v, v];
    }), { srgb: false, repeat: [1, 1] })
  );
  _stoneField = null;
  return { map, bumpRough };
}

export function getCocoraMossyWoodPbr() {
  const map = cachedTex('cocora_mossy_wood_512_d', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      // Base neutra cálida clara para multiplicar limpiamente los vertexColors de cercas, barriles, troncos y sacos
      ctx.fillStyle = '#d8cfc2';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(6102);
      for (let i = 0; i < 220; i++) {
        ctx.strokeStyle = i % 3 === 0 ? 'rgba(72, 48, 28, 0.34)' : 'rgba(250, 244, 232, 0.28)';
        ctx.lineWidth = 1.2 + r() * 3.2;
        const x = r() * w;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + (r() - 0.5) * 28, h * 0.35, x + (r() - 0.5) * 28, h * 0.7, x, h);
        ctx.stroke();
      }
      // Manchas orgánicas de musgo andino y liquen sobre madera húmeda
      for (let m = 0; m < 34; m++) {
        const mx = r() * w;
        const my = r() * h;
        const mr = 12 + r() * 28;
        const g = ctx.createRadialGradient(mx, my, 2, mx, my, mr);
        g.addColorStop(0, 'rgba(92, 144, 62, 0.42)');
        g.addColorStop(1, 'rgba(92, 144, 62, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(mx, my, mr, 0, Math.PI * 2);
        ctx.fill();
      }
    }, { srgb: true, repeat: [1, 1] })
  );
  const bumpRough = cachedTex('cocora_mossy_wood_512_br', () =>
    makeProceduralTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#b8b8b8';
      ctx.fillRect(0, 0, w, h);
      const r = texRng(6102);
      for (let i = 0; i < 240; i++) {
        ctx.strokeStyle = i % 2 === 0 ? '#545454' : '#e8e8e8';
        ctx.lineWidth = 1.2 + r() * 3.2;
        const x = r() * w;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + (r() - 0.5) * 28, h * 0.35, x + (r() - 0.5) * 28, h * 0.7, x, h);
        ctx.stroke();
      }
    }, { srgb: false, repeat: [1, 1] })
  );
  return { map, bumpRough };
}

/** Genera coordenadas UV en caja triplanar sobre cualquier BufferGeometry que no tenga atributo `uv`. */
export function ensureArchitecturalUVs(geo, scale = 0.42) {
  if (!geo || geo.attributes.uv || !geo.attributes.position) return geo;
  const pos = geo.attributes.position;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(nrm.getX(i));
    const ay = Math.abs(nrm.getY(i));
    const az = Math.abs(nrm.getZ(i));
    if (ay >= ax && ay >= az) {
      uvs[i * 2] = x * scale;
      uvs[i * 2 + 1] = z * scale;
    } else if (ax >= az) {
      uvs[i * 2] = z * scale;
      uvs[i * 2 + 1] = y * scale;
    } else {
      uvs[i * 2] = x * scale;
      uvs[i * 2 + 1] = y * scale;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}
