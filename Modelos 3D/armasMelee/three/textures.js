// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.
import * as THREE from 'three';
import { fullerCenters, fullerWindow, getBladeProfile } from './bladeProfile.js';
/**
 * TEXTURAS PROCEDURALES EN <canvas> — sin patrones cuadrados.
 *  - Ningún grano es un rectángulo: todo son trazos curvos (bezier) o motas circulares.
 *  - Cada marca se dibuja con `tiled()`, así las texturas tilean sin costuras visibles.
 *  - Las hojas se pintan con el MISMO contorno que su malla (UV = caja envolvente),
 *    de modo que vaceos, filo, grabados y temple caen exactamente en su sitio.
 *  - Las cachas son periódicas en X para envolver el mango sin cortes.
 */
const GRIP_SIZE = 512;
const BLADE_W = 384;
const BLADE_H = 768;
const textureCache = new Map();
const materialCache = new Map();
const bladeTextureCache = new Map();
const bladeMaterialCache = new Map();
let seed = 20260214;
const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
};
const range = (a, b) => a + (b - a) * rand();
const pick = (items) => items[Math.floor(rand() * items.length)];
function surface(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    return { canvas, ctx, w, h };
}
function makeTexture(canvas, opts = {}) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    const wrap = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapS = wrap;
    tex.wrapT = wrap;
    if (opts.repeat)
        tex.repeat.set(opts.repeat[0], opts.repeat[1]);
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
}
/** Dibuja una marca en su posición y en las copias necesarias para que el patrón tilee */
function tiled(ctx, w, h, x, y, r, draw) {
    for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
            if (x + ox + r < 0 || x + ox - r > w || y + oy + r < 0 || y + oy - r > h)
                continue;
            ctx.save();
            ctx.translate(ox, oy);
            draw();
            ctx.restore();
        }
    }
}
function vGradient(ctx, h, stops) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    return g;
}
function speckle(ctx, w, h, count, rMin, rMax, colors, alpha) {
    for (let i = 0; i < count; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const r = range(rMin, rMax);
        ctx.fillStyle = pick(colors);
        ctx.globalAlpha = alpha * range(0.4, 1);
        tiled(ctx, w, h, x, y, r, () => {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
        });
    }
    ctx.globalAlpha = 1;
}
function curvedScratches(ctx, w, h, count, lenMin, lenMax, light, dark, alpha) {
    for (let i = 0; i < count; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const ang = rand() * Math.PI * 2;
        const len = range(lenMin, lenMax);
        const bend = range(-1, 1) * len * 0.25;
        const ex = x + Math.cos(ang) * len;
        const ey = y + Math.sin(ang) * len;
        const cx = (x + ex) / 2 - Math.sin(ang) * bend;
        const cy = (y + ey) / 2 + Math.cos(ang) * bend;
        ctx.strokeStyle = rand() > 0.5 ? light : dark;
        ctx.globalAlpha = alpha * range(0.3, 1);
        ctx.lineWidth = range(0.4, 1.3);
        ctx.lineCap = 'round';
        tiled(ctx, w, h, x, y, len, () => {
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.quadraticCurveTo(cx, cy, ex, ey);
            ctx.stroke();
        });
    }
    ctx.globalAlpha = 1;
}
/** Fibras horizontales periódicas en X (sin costura al envolver) */
function fibers(ctx, w, h, count, colorA, colorB, alpha) {
    for (let i = 0; i < count; i++) {
        const y0 = rand() * h;
        const k = 1 + Math.floor(rand() * 2);
        const amp = range(2, 7);
        const ph = rand() * Math.PI * 2;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 8) {
            const yy = y0 + Math.sin((x / w) * Math.PI * 2 * k + ph) * amp + Math.sin((x / w) * Math.PI * 2 * (k * 3) + ph * 1.7) * amp * 0.22;
            if (x === 0)
                ctx.moveTo(x, yy);
            else
                ctx.lineTo(x, yy);
        }
        ctx.strokeStyle = rand() > 0.5 ? colorA : colorB;
        ctx.globalAlpha = alpha * range(0.25, 1);
        ctx.lineWidth = range(0.5, 2.5);
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
}
function wood(ctx, w, h, base, dark, knots) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    fibers(ctx, w, h, 80, dark, 'rgba(255,220,170,1)', 0.22);
    for (let k = 0; k < knots; k++) {
        const x = range(40, w - 40);
        const y = range(40, h - 40);
        for (let r = 22; r > 0; r -= 4) {
            ctx.beginPath();
            ctx.ellipse(x, y, r * 1.6, r, rand() * 0.6, 0, Math.PI * 2);
            ctx.strokeStyle = dark;
            ctx.globalAlpha = 0.12;
            ctx.lineWidth = 1;
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
    }
    curvedScratches(ctx, w, h, 40, 30, 120, 'rgba(255,230,190,1)', dark, 0.08);
}
function braid(ctx, w, h) {
    for (let i = -1; i < 18; i++) {
        const y0 = (i / 16) * h;
        const amp = h * 0.035;
        const phase = i % 2 ? 0 : Math.PI;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 6) {
            const y = y0 + Math.sin((x / w) * Math.PI * 2 * 4 + phase) * amp;
            if (x === 0)
                ctx.moveTo(x, y);
            else
                ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(38,22,10,0.6)';
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(206,164,112,0.32)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
    }
}
function tricolorBands(ctx, w, h) {
    const colors = ['#f2c53d', '#2f5da8', '#b62b31'];
    colors.forEach((c, k) => {
        const yk = h * (0.26 + k * 0.22);
        const ph = k * 0.8;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 8) {
            const y = yk + Math.sin((x / w) * Math.PI * 2 * 2 + ph) * h * 0.03;
            if (x === 0)
                ctx.moveTo(x, y);
            else
                ctx.lineTo(x, y);
        }
        ctx.strokeStyle = c;
        ctx.globalAlpha = 0.86;
        ctx.lineWidth = h * 0.06;
        ctx.stroke();
    });
    ctx.globalAlpha = 1;
}
function wrapBands(ctx, w, h) {
    for (let i = 0; i < 22; i++) {
        const y0 = (i / 21) * h;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 8) {
            const y = y0 + Math.sin((x / w) * Math.PI * 2 * 2) * 6;
            if (x === 0)
                ctx.moveTo(x, y);
            else
                ctx.lineTo(x, y);
        }
        ctx.strokeStyle = i % 2 ? 'rgba(255,200,150,0.35)' : 'rgba(70,26,6,0.45)';
        ctx.lineWidth = 10;
        ctx.stroke();
    }
}
function carvings(ctx, w, h) {
    for (let i = 0; i < 12; i++) {
        const y0 = rand() * h;
        const y1 = rand() * h;
        const c = rand() * h;
        ctx.beginPath();
        ctx.moveTo(0, y0);
        ctx.bezierCurveTo(w * 0.3, c, w * 0.7, h - c, w, y1);
        ctx.strokeStyle = 'rgba(24,10,6,0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,200,150,0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();
    }
}
function makeGripCanvas(key) {
    const { canvas, ctx, w, h } = surface(GRIP_SIZE, GRIP_SIZE);
    const fill = (stops) => {
        ctx.fillStyle = vGradient(ctx, h, stops);
        ctx.fillRect(0, 0, w, h);
    };
    switch (key) {
        case 'guayacan':
            wood(ctx, w, h, '#4a2d1c', '#1e1008', 5);
            break;
        case 'bakelite':
            fill(['#262a2b', '#121415', '#1c1f20']);
            fibers(ctx, w, h, 22, 'rgba(180,190,192,1)', 'rgba(0,0,0,1)', 0.08);
            speckle(ctx, w, h, 900, 0.4, 1.2, ['#c9d2d4', '#050606'], 0.18);
            break;
        case 'ochre':
            fill(['#c9a456', '#8f6d2f', '#b5893f']);
            speckle(ctx, w, h, 240, 3, 11, ['#efe2c4', '#6e5220'], 0.16);
            curvedScratches(ctx, w, h, 60, 30, 90, 'rgba(255,240,200,1)', 'rgba(70,50,20,1)', 0.18);
            break;
        case 'horn':
            fill(['#ebe4cf', '#bcb097', '#e1d9c2']);
            fibers(ctx, w, h, 46, 'rgba(120,104,74,1)', 'rgba(255,255,250,1)', 0.14);
            break;
        case 'terracotta':
            fill(['#b25b40', '#7a3524', '#9a4530']);
            speckle(ctx, w, h, 1100, 0.4, 1.5, ['#3a170e', '#e59a7a'], 0.24);
            break;
        case 'jungle':
            fill(['#55663f', '#2e3a27', '#43533a']);
            curvedScratches(ctx, w, h, 240, 24, 90, 'rgba(190,210,160,1)', 'rgba(18,26,16,1)', 0.32);
            break;
        case 'leather':
            fill(['#9b6a3e', '#643d21']);
            braid(ctx, w, h);
            speckle(ctx, w, h, 600, 0.5, 1.2, ['#2a170b', '#d7aa74'], 0.15);
            break;
        case 'tricolor':
            wood(ctx, w, h, '#5a3d27', '#241508', 3);
            tricolorBands(ctx, w, h);
            break;
        case 'graphite':
            fill(['#353b3d', '#1c2022']);
            speckle(ctx, w, h, 1400, 0.4, 1.1, ['#9aa4a6', '#0d0f10'], 0.2);
            curvedScratches(ctx, w, h, 120, 30, 120, 'rgba(160,170,172,1)', 'rgba(0,0,0,1)', 0.12);
            break;
        case 'carvedWood':
            wood(ctx, w, h, '#733d2b', '#2a1109', 7);
            carvings(ctx, w, h);
            break;
        case 'orangeWrap':
            fill(['#d86d2e', '#8f4117']);
            wrapBands(ctx, w, h);
            break;
        case 'plateSteel':
            fill(['#b7c0c4', '#687176']);
            fibers(ctx, w, h, 60, 'rgba(255,255,255,1)', 'rgba(0,0,0,1)', 0.14);
            break;
    }
    return canvas;
}
export function gripTexture(key) {
    const id = `grip:${key}`;
    const hit = textureCache.get(id);
    if (hit)
        return hit;
    const tex = makeTexture(makeGripCanvas(key), { repeat: [1, 1] });
    textureCache.set(id, tex);
    return tex;
}
export function gripMaterial(key, tint, wrap = false) {
    const id = `m:grip:${key}:${tint}:${wrap}`;
    const hit = materialCache.get(id);
    if (hit)
        return hit;
    const map = gripTexture(key);
    const mat = new THREE.MeshStandardMaterial({
        map,
        bumpMap: map,
        bumpScale: 0.6,
        color: new THREE.Color(tint),
        metalness: key === 'plateSteel' ? 0.8 : 0.1,
        roughness: wrap ? 0.7 : 0.55,
        envMapIntensity: 0.9,
    });
    materialCache.set(id, mat);
    return mat;
}
export function plainMaterial(color, metalness = 0.7, roughness = 0.32) {
    const id = `m:plain:${color}:${metalness}:${roughness}`;
    const hit = materialCache.get(id);
    if (hit)
        return hit;
    const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(color),
        metalness,
        roughness,
        envMapIntensity: 1.2,
    });
    materialCache.set(id, mat);
    return mat;
}
/* ---------------- Hojas: textura derivada del mismo contorno ---------------- */
const PALETTE = {
    mirror: ['#e2eaed', '#c3cfd4', '#94a3aa', '#e6edf0'],
    satin: ['#c7d2d8', '#93a3ad', '#6e7f8a', '#b7c5cd'],
    forged: ['#8e9296', '#616669', '#4b5053', '#7c8285'],
    tempered: ['#e3e9eb', '#b2bcc1', '#8a969c', '#dfe6e8'],
    blued: ['#55606a', '#303942', '#1f262c', '#424d56'],
    agedBrass: ['#d2bb85', '#9c8653', '#73613c', '#c0a86c'],
    damascus: ['#7b8186', '#4e5459', '#959ca1', '#606568'],
    chrome: ['#fdfefe', '#d3dce0', '#97a5ac', '#f2f6f7'],
    oliveCoat: ['#6f7a58', '#515b41', '#424c34', '#5e6a4a'],
    patina: ['#7d6d5c', '#5a4e42', '#3f372f', '#6b5c4d'],
    blackTanto: ['#3d4447', '#262c2f', '#1b1f21', '#30373a'],
};
function brushed(env, count) {
    const { ctx, W, H, bump } = env;
    for (let i = 0; i < count; i++) {
        const x0 = rand() * W;
        const y0 = rand() * H;
        const span = H * range(0.18, 0.6);
        const bow = range(-0.5, 0.5) * W * 0.05;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(x0 + bow, y0 - span * 0.5, x0 + range(-4, 4), y0 - span);
        const light = rand() > 0.5;
        ctx.strokeStyle = bump
            ? light ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.28)'
            : light ? 'rgba(255,255,255,0.2)' : 'rgba(8,12,16,0.18)';
        ctx.lineWidth = range(0.4, 1.4);
        ctx.lineCap = 'round';
        ctx.stroke();
    }
}
function paintMottle(env) {
    const { ctx, W, H, bump, config } = env;
    const count = bump ? 14 : 30;
    const lightKeys = ['mirror', 'chrome', 'tempered', 'satin'];
    const isLight = lightKeys.includes(config.steel.key);
    for (let i = 0; i < count; i++) {
        const x = rand() * W;
        const y = rand() * H;
        const r = range(16, 70);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, bump || isLight ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
}
function reflectionBand(env) {
    const { ctx, W, H } = env;
    const g = ctx.createLinearGradient(0, H * 0.15, W, H * 0.6);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.05)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
}
function temperBands(env) {
    const { ctx, W, H } = env;
    for (let k = 0; k < 9; k++) {
        const y0 = H * (0.14 + k * 0.075);
        const ph = rand() * Math.PI * 2;
        ctx.beginPath();
        for (let x = -8; x <= W + 8; x += 8) {
            const y = y0 + Math.sin((x / W) * Math.PI * 2 + ph) * 10;
            if (x <= -8)
                ctx.moveTo(x, y);
            else
                ctx.lineTo(x, y);
        }
        ctx.strokeStyle = k % 2 ? 'rgba(196,152,82,0.13)' : 'rgba(72,112,170,0.12)';
        ctx.lineWidth = 12;
        ctx.stroke();
    }
}
function ripples(env) {
    const { ctx, W, H, bump } = env;
    for (let k = 0; k < 24; k++) {
        const y0 = (k / 24) * H + range(-6, 6);
        const amp = range(5, 13);
        const f = (Math.PI * 2) / (W * range(0.55, 1.1));
        const ph = rand() * Math.PI * 2;
        ctx.beginPath();
        for (let x = -8; x <= W + 8; x += 6) {
            const y = y0 + Math.sin(x * f + ph) * amp + Math.sin(x * f * 2.6 + ph) * amp * 0.28;
            if (x <= -8)
                ctx.moveTo(x, y);
            else
                ctx.lineTo(x, y);
        }
        const dark = k % 2 === 1;
        ctx.strokeStyle = bump
            ? dark ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.55)'
            : dark ? 'rgba(18,22,26,0.42)' : 'rgba(236,243,246,0.34)';
        ctx.lineWidth = range(1.1, 3.2);
        ctx.stroke();
    }
}
function insideSample(env) {
    const { ctx, outline, W, H } = env;
    for (let t = 0; t < 1200; t++) {
        const x = rand() * W;
        const y = rand() * H;
        if (ctx.isPointInPath(outline, x, y))
            return [x, y];
    }
    return null;
}
function dimples(env) {
    const { ctx, bump } = env;
    for (let i = 0; i < 110; i++) {
        const p = insideSample(env);
        if (!p)
            break;
        const [x, y] = p;
        const r = range(3, 9);
        const hi = ctx.createRadialGradient(x + r * 0.3, y + r * 0.3, 0, x, y, r);
        hi.addColorStop(0, bump ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.13)');
        hi.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = hi;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        const sh = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
        sh.addColorStop(0, bump ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.16)');
        sh.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sh;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
}
function patina(env) {
    const { ctx, bump } = env;
    for (let i = 0; i < 40; i++) {
        const p = insideSample(env);
        if (!p)
            break;
        const [x, y] = p;
        const r = range(10, 46);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, bump ? 'rgba(0,0,0,0.35)' : 'rgba(120,78,44,0.32)');
        g.addColorStop(1, bump ? 'rgba(0,0,0,0)' : 'rgba(60,40,28,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
}
/** Vaceos: se siguen con la misma ventana que la geometría (u → intervalo real) */
function fullers(env) {
    const { ctx, profile, toC, bump, config } = env;
    for (const uC of fullerCenters(config)) {
        const left = [];
        const right = [];
        for (let v = 0.06; v <= 0.68; v += 0.01) {
            const y = v * profile.height;
            const [lo, hi] = profile.span(y);
            if (!(hi > lo))
                continue;
            const xc = lo + (hi - lo) * uC;
            const gw = (hi - lo) * 0.09 * fullerWindow(v);
            if (gw < 0.0005)
                continue;
            left.push(toC(xc - gw, y));
            right.push(toC(xc + gw, y));
        }
        if (left.length < 2)
            continue;
        ctx.beginPath();
        left.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        for (let i = right.length - 1; i >= 0; i--)
            ctx.lineTo(right[i][0], right[i][1]);
        ctx.closePath();
        ctx.fillStyle = bump ? 'rgba(40,40,40,0.9)' : 'rgba(10,14,18,0.3)';
        ctx.fill();
        ctx.beginPath();
        right.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.strokeStyle = bump ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
    }
}
/** Grabado ornamental a buril (vides curvas) y cinta tricolor de la peinilla de gala */
function engraving(env) {
    const { ctx, profile, toC, bump, config, W, H } = env;
    if (config.id === 'peinilla-gala') {
        const ribbons = [
            ['#e7b93a', 0.2],
            ['#2f5da8', 0.245],
            ['#b62b31', 0.29],
        ];
        for (const [color, uC] of ribbons) {
            ctx.beginPath();
            let first = true;
            for (let v = 0.1; v <= 0.52; v += 0.01) {
                const y = v * profile.height;
                const [lo, hi] = profile.span(y);
                if (!(hi > lo))
                    continue;
                const [x, yy] = toC(lo + (hi - lo) * uC, y);
                if (first)
                    ctx.moveTo(x, yy);
                else
                    ctx.lineTo(x, yy);
                first = false;
            }
            ctx.strokeStyle = bump ? '#ffffff' : color;
            ctx.lineWidth = 5;
            ctx.lineCap = 'round';
            ctx.globalAlpha = 0.9;
            ctx.stroke();
            ctx.globalAlpha = 1;
        }
    }
    for (let k = 0; k < 7; k++) {
        const sx = W * range(0.3, 0.8);
        const sy = H * range(0.25, 0.7);
        if (!ctx.isPointInPath(env.outline, sx, sy))
            continue;
        const dx1 = range(-40, 40);
        const dx2 = range(-40, 40);
        const dx3 = range(-28, 28);
        const dy = range(120, 200);
        const path = new Path2D();
        path.moveTo(sx, sy);
        path.bezierCurveTo(sx + dx1, sy - 60, sx + dx2, sy - 120, sx + dx3, sy - dy);
        ctx.strokeStyle = bump ? 'rgba(0,0,0,0.8)' : 'rgba(54,60,64,0.6)';
        ctx.lineWidth = 1.2;
        ctx.stroke(path);
        ctx.save();
        ctx.translate(0.8, 0.8);
        ctx.strokeStyle = bump ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.32)';
        ctx.stroke(path);
        ctx.restore();
    }
}
/** Desgaste del filo: arañazos curvos que nacen en el borde y se internan */
function edgeWear(env) {
    const { ctx, profile, toC, bump } = env;
    const C = profile.contour;
    const N = C.length;
    let drawn = 0;
    for (let t = 0; t < 2400 && drawn < 70; t++) {
        const i = Math.floor(rand() * N);
        if (profile.contourS[i] < 0.6)
            continue;
        const p = C[i];
        const a = C[(i - 1 + N) % N];
        const b = C[(i + 1) % N];
        const tx = b.x - a.x;
        const ty = b.y - a.y;
        const tl = Math.hypot(tx, ty) || 1;
        const d = range(0.002, 0.016);
        const along = range(-0.01, 0.01);
        const qx = p.x - (ty / tl) * d + (tx / tl) * along;
        const qy = p.y + (tx / tl) * d + (ty / tl) * along;
        const [x0, y0] = toC(p.x, p.y);
        const [x1, y1] = toC(qx, qy);
        const mx = (x0 + x1) / 2 + range(-3, 3);
        const my = (y0 + y1) / 2 + range(-3, 3);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(mx, my, x1, y1);
        ctx.strokeStyle = bump ? 'rgba(255,255,255,0.7)' : 'rgba(230,236,238,0.42)';
        ctx.lineWidth = range(0.5, 1.2);
        ctx.lineCap = 'round';
        ctx.stroke();
        drawn++;
    }
}
/** Ricasso: línea curva que separa la zona sin filo cerca de la guarda */
function choil(env) {
    const { ctx, profile, toC, bump } = env;
    const y = 0.085 * profile.height;
    const [lo, hi] = profile.span(y);
    if (!(hi > lo))
        return;
    const [x0, y0] = toC(lo, y);
    const [x1, y1] = toC(hi, y);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) / 2, y0 + 7, x1, y1);
    ctx.strokeStyle = bump ? 'rgba(0,0,0,0.9)' : 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
}
/** Filo pulido brillante y lomo oscuro: bordes limpios y legibles */
function edgeHighlight(env) {
    const { ctx, profile, toC, bump } = env;
    const C = profile.contour;
    const S = profile.contourS;
    const N = C.length;
    ctx.beginPath();
    let open = false;
    for (let i = 0; i < N; i++) {
        const [x, y] = toC(C[i].x, C[i].y);
        if (S[i] > 0.82) {
            if (!open) {
                ctx.moveTo(x, y);
                open = true;
            }
            else {
                ctx.lineTo(x, y);
            }
        }
        else {
            open = false;
        }
    }
    ctx.strokeStyle = bump ? '#ffffff' : 'rgba(246,250,251,0.96)';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.beginPath();
    open = false;
    for (let i = 0; i < N; i++) {
        const [x, y] = toC(C[i].x, C[i].y);
        if (S[i] < 0.1) {
            if (!open) {
                ctx.moveTo(x, y);
                open = true;
            }
            else {
                ctx.lineTo(x, y);
            }
        }
        else {
            open = false;
        }
    }
    ctx.strokeStyle = bump ? '#000000' : 'rgba(10,12,14,0.42)';
    ctx.lineWidth = 3;
    ctx.stroke();
}
function paintStyle(env) {
    const { ctx, W, H, bump, config } = env;
    const key = config.steel.key;
    switch (key) {
        case 'mirror':
            if (!bump)
                reflectionBand(env);
            curvedScratches(ctx, W, H, bump ? 30 : 60, 30, 110, bump ? '#ffffff' : 'rgba(255,255,255,1)', bump ? '#000000' : 'rgba(40,50,56,1)', 0.14);
            break;
        case 'chrome':
            if (!bump)
                reflectionBand(env);
            curvedScratches(ctx, W, H, 50, 40, 140, 'rgba(255,255,255,1)', 'rgba(60,70,76,1)', 0.12);
            break;
        case 'tempered':
            if (!bump)
                temperBands(env);
            break;
        case 'damascus':
            ripples(env);
            break;
        case 'forged':
            curvedScratches(ctx, W, H, 90, 20, 70, 'rgba(230,236,238,1)', 'rgba(20,24,26,1)', 0.16);
            break;
        case 'agedBrass':
            speckle(ctx, W, H, 80, 6, 20, ['rgba(60,80,58,1)', 'rgba(230,220,170,1)'], bump ? 0.4 : 0.22);
            break;
        case 'blued':
            curvedScratches(ctx, W, H, 60, 30, 100, 'rgba(150,170,180,1)', 'rgba(0,0,0,1)', 0.09);
            break;
        case 'oliveCoat':
            speckle(ctx, W, H, 1400, 0.4, 1.3, ['#9aa38a', '#1f2519'], 0.28);
            break;
        case 'patina':
            speckle(ctx, W, H, 700, 0.4, 1.4, ['#1a1612', '#b98a5a'], 0.22);
            break;
        case 'blackTanto':
            speckle(ctx, W, H, 1200, 0.4, 1.2, ['#8a9598', '#0a0c0d'], 0.14);
            break;
        case 'satin':
        default:
            break;
    }
}
function paintBladeCanvas(ctx, config, profile, bump) {
    const W = BLADE_W;
    const H = BLADE_H;
    const toC = (x, y) => {
        const [u, v] = profile.uvOf(x, y);
        return [u * W, (1 - v) * H];
    };
    const outline = new Path2D();
    profile.contour.forEach((p, i) => {
        const [cx, cy] = toC(p.x, p.y);
        if (i === 0)
            outline.moveTo(cx, cy);
        else
            outline.lineTo(cx, cy);
    });
    outline.closePath();
    const env = { ctx, config, profile, outline, bump, W, H, toC };
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.clip(outline);
    const base = ctx.createLinearGradient(0, 0, 0, H);
    if (bump) {
        base.addColorStop(0, '#8c8c8c');
        base.addColorStop(1, '#7e7e7e');
    }
    else {
        const pal = PALETTE[config.steel.key];
        pal.forEach((c, i) => base.addColorStop(i / (pal.length - 1), c));
    }
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, H);
    brushed(env, bump ? 240 : 320);
    paintMottle(env);
    paintStyle(env);
    if (config.features.includes('hammer'))
        dimples(env);
    if (config.features.includes('patina'))
        patina(env);
    if (config.features.includes('fuller'))
        fullers(env);
    if (config.features.includes('engraving'))
        engraving(env);
    edgeWear(env);
    choil(env);
    edgeHighlight(env);
    ctx.restore();
}
const bladeCanvasSet = (config) => {
    const profile = getBladeProfile(config);
    const color = surface(BLADE_W, BLADE_H);
    paintBladeCanvas(color.ctx, config, profile, false);
    const bump = surface(BLADE_W, BLADE_H);
    paintBladeCanvas(bump.ctx, config, profile, true);
    return { color: color.canvas, bump: bump.canvas };
};
/** Materiales de hoja: cara (0), paredes de lomo/filo (1) y banda de bisel del filo (2) */
export function bladeMaterials(config) {
    const hit = bladeMaterialCache.get(config.id);
    if (hit)
        return hit;
    let set = bladeTextureCache.get(config.id);
    if (!set) {
        const canvases = bladeCanvasSet(config);
        set = {
            map: makeTexture(canvases.color, { clamp: true }),
            bump: makeTexture(canvases.bump, { srgb: false, clamp: true }),
        };
        bladeTextureCache.set(config.id, set);
    }
    const polished = ['mirror', 'chrome', 'damascus', 'satin', 'tempered'].includes(config.steel.key);
    // Los aceros espejo reflejan mucho: bajar la intensidad evita que se quemen.
    const mirrorKeys = ['chrome', 'mirror'];
    const face = new THREE.MeshPhysicalMaterial({
        map: set.map,
        bumpMap: set.bump,
        bumpScale: 0.85,
        color: '#ffffff',
        metalness: config.steel.metalness,
        roughness: config.steel.roughness,
        envMapIntensity: 2.3,
        clearcoat: polished ? 0.4 : 0.08,
        clearcoatRoughness: 0.14,
    });
    const edgeWall = new THREE.MeshPhysicalMaterial({
        map: set.map,
        color: '#aab6bb',
        metalness: 1,
        roughness: 0.18,
        envMapIntensity: 2.6,
        clearcoat: 0.5,
        clearcoatRoughness: 0.1,
    });
    const bevel = new THREE.MeshPhysicalMaterial({
        map: set.map,
        color: '#eef4f6',
        metalness: 1,
        roughness: 0.045,
        envMapIntensity: mirrorKeys.includes(config.steel.key) ? 2 : 4,
        clearcoat: 0.85,
        clearcoatRoughness: 0.03,
    });
    const triple = [face, edgeWall, bevel];
    bladeMaterialCache.set(config.id, triple);
    return triple;
}
/* ---------------- Entorno: radiales, suelo, tablones y diana ---------------- */
export function radialTexture(inner, outer, size = 512) {
    const { canvas, ctx } = surface(size, size);
    const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.04, size / 2, size / 2, size * 0.5);
    g.addColorStop(0, inner);
    g.addColorStop(0.55, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return makeTexture(canvas, { clamp: true });
}
export function stoneFloorTexture() {
    const { canvas, ctx, w, h } = surface(1024, 1024);
    ctx.fillStyle = '#151616';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 130; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const r = range(20, 110);
        const l = Math.round(24 + rand() * 24);
        tiled(ctx, w, h, x, y, r, () => {
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, `rgba(${l},${l - 1},${l - 3},0.5)`);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
        });
    }
    speckle(ctx, w, h, 9000, 0.5, 1.7, ['#2e3030', '#3f3f3c', '#0b0c0c'], 0.5);
    for (let i = 0; i < 30; i++) {
        const pts = [];
        let cx = rand() * w;
        let cy = rand() * h;
        pts.push([cx, cy]);
        for (let s = 0; s < 8; s++) {
            cx += range(-45, 45);
            cy += range(-45, 45);
            pts.push([cx, cy]);
        }
        const sx = pts[0][0];
        const sy = pts[0][1];
        ctx.strokeStyle = `rgba(8,9,9,${range(0.2, 0.5)})`;
        ctx.lineWidth = range(0.6, 2);
        tiled(ctx, w, h, sx, sy, 360, () => {
            ctx.beginPath();
            pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.stroke();
        });
    }
    return makeTexture(canvas, { repeat: [5, 5] });
}
export function woodPlankTexture() {
    const { canvas, ctx, w, h } = surface(512, 512);
    ctx.fillStyle = '#3a2b21';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
        const x0 = rand() * w;
        const k = 1 + Math.floor(rand() * 3);
        const amp = range(3, 8);
        const ph = rand() * Math.PI * 2;
        ctx.beginPath();
        for (let y = 0; y <= h; y += 8) {
            const x = x0 + Math.sin((y / h) * Math.PI * 2 * k + ph) * amp;
            if (y === 0)
                ctx.moveTo(x, y);
            else
                ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(${20 + rand() * 30},${14 + rand() * 20},${10 + rand() * 14},${0.2 + rand() * 0.4})`;
        ctx.lineWidth = 0.8 + rand() * 3;
        ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(10,8,6,0.75)';
    ctx.lineWidth = 6;
    for (let i = 0; i <= 3; i++) {
        const y = (i / 3) * h;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
    }
    curvedScratches(ctx, w, h, 120, 30, 120, 'rgba(200,160,120,1)', 'rgba(10,8,6,1)', 0.25);
    return makeTexture(canvas, { repeat: [2, 2] });
}
export function targetTexture() {
    const { canvas, ctx, w, h } = surface(512, 512);
    const g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.6);
    g.addColorStop(0, '#8a6a45');
    g.addColorStop(0.5, '#6a4e32');
    g.addColorStop(1, '#3b2c1f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let r = 26; r < w * 0.52; r += 30) {
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
        ctx.strokeStyle = r % 60 === 26 ? 'rgba(226,220,205,0.6)' : 'rgba(200,80,48,0.55)';
        ctx.lineWidth = 5;
        ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 16, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(224,110,58,0.85)';
    ctx.fill();
    curvedScratches(ctx, w, h, 140, 20, 60, 'rgba(60,44,30,1)', 'rgba(30,22,15,1)', 0.22);
    return makeTexture(canvas);
}
