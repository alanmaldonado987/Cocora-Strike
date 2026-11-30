// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.
import * as THREE from 'three';
// --- Ruido de valor con tiling perfecto (hash entero determinista) ---------------
function hash2(ix, iy) {
    let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function smooth(t) {
    return t * t * (3 - 2 * t);
}
/** Ruido de valor con periodo `period` para que la textura tilee sin costuras. */
function valueNoise(x, y, period) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const tx = smooth(x - xi);
    const ty = smooth(y - yi);
    const wrap = (v) => ((v % period) + period) % period;
    const x0 = wrap(xi);
    const x1 = wrap(xi + 1);
    const y0 = wrap(yi);
    const y1 = wrap(yi + 1);
    const a = hash2(x0, y0);
    const b = hash2(x1, y0);
    const c = hash2(x0, y1);
    const d = hash2(x1, y1);
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
}
/** Ruido fractal (fbm) de 4 octavas. */
export function fbm(x, y, period, octaves = 4) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let freq = 1;
    for (let o = 0; o < octaves; o++) {
        sum += valueNoise(x * freq, y * freq, period * freq) * amp;
        norm += amp;
        amp *= 0.5;
        freq *= 2;
    }
    return sum / norm;
}
function createCanvas(size) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx)
        throw new Error('Canvas 2D no disponible');
    return { canvas, ctx };
}
/**
 * Construye color + normal + roughness a partir de una función de muestreo por píxel.
 * El normal map se calcula con un operador Sobel sobre el buffer de altura.
 */
export function buildSurface(size, period, sampler, options = {}) {
    const normalStrength = options.normalStrength ?? 2.2;
    const repeat = options.repeat ?? 1;
    const color = createCanvas(size);
    const rough = createCanvas(size);
    const normal = createCanvas(size);
    const colorImg = color.ctx.createImageData(size, size);
    const roughImg = rough.ctx.createImageData(size, size);
    const normalImg = normal.ctx.createImageData(size, size);
    const height = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = (x / size) * period;
            const v = (y / size) * period;
            const s = sampler(u, v, x, y);
            const i = y * size + x;
            const o = i * 4;
            colorImg.data[o] = Math.round(Math.min(1, Math.max(0, s.r)) * 255);
            colorImg.data[o + 1] = Math.round(Math.min(1, Math.max(0, s.g)) * 255);
            colorImg.data[o + 2] = Math.round(Math.min(1, Math.max(0, s.b)) * 255);
            colorImg.data[o + 3] = 255;
            const rv = Math.round(Math.min(1, Math.max(0, s.rough)) * 255);
            roughImg.data[o] = rv;
            roughImg.data[o + 1] = rv;
            roughImg.data[o + 2] = rv;
            roughImg.data[o + 3] = 255;
            height[i] = s.h;
        }
    }
    // Derivación del normal map por Sobel con muestreo envolvente (tileable)
    const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const tl = at(x - 1, y - 1);
            const t = at(x, y - 1);
            const tr = at(x + 1, y - 1);
            const l = at(x - 1, y);
            const r = at(x + 1, y);
            const bl = at(x - 1, y + 1);
            const b = at(x, y + 1);
            const br = at(x + 1, y + 1);
            const dx = tl + 2 * l + bl - (tr + 2 * r + br);
            const dy = tl + 2 * t + tr - (bl + 2 * b + br);
            let nx = dx * normalStrength;
            let ny = dy * normalStrength;
            const nz = 1;
            const len = Math.hypot(nx, ny, nz) || 1;
            nx /= len;
            ny /= len;
            const o = (y * size + x) * 4;
            normalImg.data[o] = Math.round((nx * 0.5 + 0.5) * 255);
            normalImg.data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
            normalImg.data[o + 2] = Math.round((nz / len * 0.5 + 0.5) * 255);
            normalImg.data[o + 3] = 255;
        }
    }
    color.ctx.putImageData(colorImg, 0, 0);
    rough.ctx.putImageData(roughImg, 0, 0);
    normal.ctx.putImageData(normalImg, 0, 0);
    const map = new THREE.CanvasTexture(color.canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const roughnessMap = new THREE.CanvasTexture(rough.canvas);
    const normalMap = new THREE.CanvasTexture(normal.canvas);
    for (const tex of [map, roughnessMap, normalMap]) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeat, repeat);
        tex.anisotropy = 4;
    }
    return {
        map,
        normalMap,
        roughnessMap,
        dispose: () => {
            map.dispose();
            normalMap.dispose();
            roughnessMap.dispose();
        },
    };
}
function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
}
// --- Superficies concretas ------------------------------------------------------
/** Acero cepillado con vetas direccionales de mecanizado. */
export function brushedMetalSurface(base, size = 256) {
    return buildSurface(size, 8, (u, v) => {
        const streak = fbm(u * 1.4, v * 26, 8, 3);
        const grain = fbm(u * 40, v * 40, 40, 2);
        const h = streak * 0.7 + grain * 0.3;
        const shade = 0.82 + h * 0.34;
        return {
            r: clamp01(base[0] * shade),
            g: clamp01(base[1] * shade),
            b: clamp01(base[2] * shade),
            h,
            rough: clamp01(0.34 + grain * 0.3),
        };
    }, { normalStrength: 1.5, repeat: 3 });
}
/** Metal oxidado: manchas de herrumbre sobre pintura perdida y picaduras profundas. */
export function rustedMetalSurface(size = 256) {
    return buildSurface(size, 6, (u, v) => {
        const blotch = fbm(u, v, 6, 4);
        const fine = fbm(u * 9, v * 9, 54, 3);
        const pit = fbm(u * 26, v * 26, 156, 2);
        const rust = clamp01(blotch * 1.45 - 0.34 + fine * 0.28);
        const steel = 1 - rust;
        // Mezcla acero gris azulado -> óxido naranja pardo
        const r = clamp01(steel * 0.34 + rust * (0.52 + fine * 0.3));
        const g = clamp01(steel * 0.36 + rust * (0.24 + fine * 0.16));
        const b = clamp01(steel * 0.39 + rust * (0.11 + fine * 0.08));
        const h = clamp01(0.5 + steel * 0.2 - pit * 0.55 * rust + fine * 0.14);
        return { r, g, b, h, rough: clamp01(0.3 + rust * 0.62 + pit * 0.12) };
    }, { normalStrength: 3.1, repeat: 2 });
}
/** Pintura militar con desgaste en aristas, arañazos y granulado de fábrica. */
export function paintedMetalSurface(base, size = 256) {
    return buildSurface(size, 7, (u, v) => {
        const orange = fbm(u * 12, v * 12, 84, 3);
        const chip = fbm(u * 3.2, v * 3.2, 22, 4);
        const scratch = Math.abs(fbm(u * 2.2, v * 34, 22, 2) - 0.5);
        const worn = clamp01((chip - 0.63) * 5.5) + clamp01((0.045 - scratch) * 16);
        const bare = clamp01(worn);
        const r = clamp01(base[0] * (0.86 + orange * 0.3) * (1 - bare) + 0.38 * bare);
        const g = clamp01(base[1] * (0.86 + orange * 0.3) * (1 - bare) + 0.39 * bare);
        const b = clamp01(base[2] * (0.86 + orange * 0.3) * (1 - bare) + 0.41 * bare);
        const h = clamp01(0.62 + orange * 0.16 - bare * 0.5);
        return { r, g, b, h, rough: clamp01(0.52 + orange * 0.22 - bare * 0.22) };
    }, { normalStrength: 2.0, repeat: 2 });
}
/** Cinta adhesiva americana: trama de fibra visible y pliegues longitudinales. */
export function ductTapeSurface(size = 256) {
    return buildSurface(size, 10, (u, v) => {
        const warp = Math.sin(u * 62) * 0.5 + 0.5;
        const weft = Math.sin(v * 62) * 0.5 + 0.5;
        const weave = warp * 0.5 + weft * 0.5;
        const crease = fbm(u * 1.6, v * 8, 16, 3);
        const shade = 0.78 + weave * 0.16 + crease * 0.2;
        return {
            r: clamp01(0.63 * shade),
            g: clamp01(0.645 * shade),
            b: clamp01(0.66 * shade),
            h: clamp01(weave * 0.55 + crease * 0.45),
            rough: clamp01(0.58 + weave * 0.22 - crease * 0.1),
        };
    }, { normalStrength: 2.6, repeat: 1 });
}
/** Lona de algodón gruesa para mochilas y correas. */
export function canvasClothSurface(base, size = 256) {
    return buildSurface(size, 12, (u, v) => {
        const warp = Math.abs(Math.sin(u * 44)) ** 0.6;
        const weft = Math.abs(Math.sin(v * 44)) ** 0.6;
        const weave = Math.max(warp, weft) * 0.6 + (warp + weft) * 0.2;
        const dirt = fbm(u * 1.1, v * 1.1, 13, 4);
        const shade = 0.7 + weave * 0.3 - dirt * 0.24;
        return {
            r: clamp01(base[0] * shade),
            g: clamp01(base[1] * shade),
            b: clamp01(base[2] * shade),
            h: weave,
            rough: clamp01(0.78 + dirt * 0.18),
        };
    }, { normalStrength: 2.4, repeat: 3 });
}
/** Cuerda/mecha trenzada en diagonal. */
export function braidedRopeSurface(size = 128) {
    return buildSurface(size, 8, (u, v) => {
        const twistA = Math.sin((u * 3 + v * 9) * 3.4) * 0.5 + 0.5;
        const twistB = Math.sin((u * 3 - v * 9) * 3.4) * 0.5 + 0.5;
        const strand = Math.max(twistA, twistB * 0.72);
        const fuzz = fbm(u * 20, v * 20, 160, 2);
        const shade = 0.55 + strand * 0.5 + fuzz * 0.14;
        return {
            r: clamp01(0.72 * shade),
            g: clamp01(0.6 * shade),
            b: clamp01(0.4 * shade),
            h: clamp01(strand * 0.85 + fuzz * 0.15),
            rough: clamp01(0.82 + fuzz * 0.14),
        };
    }, { normalStrength: 3.4, repeat: 1 });
}
/** Madera (nogal o laminada) con anillos y fibra longitudinal. */
export function woodSurface(variant, size = 256) {
    const warm = variant === 'nogal' ? [0.36, 0.21, 0.12] : [0.55, 0.29, 0.14];
    const dark = variant === 'nogal' ? [0.17, 0.09, 0.05] : [0.28, 0.12, 0.06];
    return buildSurface(size, 6, (u, v) => {
        const rings = Math.sin(v * 18 + Math.sin(u * 3.2) * 2.4 + fbm(u, v, 6, 3) * 3.4) * 0.5 + 0.5;
        const fiber = fbm(u * 3, v * 46, 24, 3);
        const strata = variant === 'laminada' ? Math.sin(v * 26) * 0.12 : 0;
        const t = clamp01(rings * 0.72 + fiber * 0.28 + strata);
        return {
            r: clamp01(dark[0] + (warm[0] - dark[0]) * t),
            g: clamp01(dark[1] + (warm[1] - dark[1]) * t),
            b: clamp01(dark[2] + (warm[2] - dark[2]) * t),
            h: t,
            rough: clamp01(0.52 - t * 0.18),
        };
    }, { normalStrength: 1.8, repeat: 1.6 });
}
/** Polímero moleteado (stippling) para empuñaduras y guardamanos. */
export function stippledPolymerSurface(base, size = 192) {
    return buildSurface(size, 16, (u, v) => {
        const cx = Math.floor(u);
        const cy = Math.floor(v);
        const off = cy % 2 === 0 ? 0 : 0.5;
        const dx = u - (cx + off);
        const dy = v - cy - 0.5;
        const d = Math.hypot(dx, dy);
        const bump = clamp01(1 - d / 0.46) ** 0.7;
        const grain = fbm(u * 14, v * 14, 224, 2);
        const shade = 0.78 + bump * 0.34 + grain * 0.1;
        return {
            r: clamp01(base[0] * shade),
            g: clamp01(base[1] * shade),
            b: clamp01(base[2] * shade),
            h: bump,
            rough: clamp01(0.86 - bump * 0.16),
        };
    }, { normalStrength: 4.2, repeat: 4 });
}
/** Papel de etiqueta envejecido con fibras y bordes sucios. */
export function paperSurface(size = 128) {
    return buildSurface(size, 9, (u, v) => {
        const fiber = fbm(u * 16, v * 16, 144, 3);
        const stain = fbm(u * 1.2, v * 1.2, 11, 4);
        const shade = 0.82 + fiber * 0.2 - stain * 0.22;
        return {
            r: clamp01(0.9 * shade),
            g: clamp01(0.87 * shade),
            b: clamp01(0.79 * shade),
            h: fiber,
            rough: clamp01(0.86 + stain * 0.1),
        };
    }, { normalStrength: 1.6, repeat: 1 });
}
// --- Texturas de calcomanía / UI --------------------------------------------------
function finishCanvasTexture(canvas, srgb = true) {
    const tex = new THREE.CanvasTexture(canvas);
    if (srgb)
        tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
}
/** Etiqueta industrial/militar impresa, usada como calcomanía sobre cuerpos cilíndricos. */
export function makeLabelTexture(opts) {
    const w = opts.width ?? 512;
    const h = opts.height ?? 256;
    const { canvas, ctx } = createCanvas(w);
    canvas.height = h;
    ctx.fillStyle = opts.background ?? '#d9d2bc';
    ctx.fillRect(0, 0, w, h);
    // Grano de papel
    for (let i = 0; i < 5200; i++) {
        const a = Math.random() * 0.09;
        ctx.fillStyle = Math.random() > 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
        ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    if (opts.stripes) {
        ctx.save();
        ctx.fillStyle = opts.accent ?? '#111318';
        for (let x = -h; x < w + h; x += 46) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x + 23, 0);
            ctx.lineTo(x + 23 - 26, 26);
            ctx.lineTo(x - 26, 26);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(x, h);
            ctx.lineTo(x + 23, h);
            ctx.lineTo(x + 23 - 26, h - 26);
            ctx.lineTo(x - 26, h - 26);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();
    }
    ctx.fillStyle = opts.foreground ?? '#16181d';
    ctx.textAlign = 'center';
    ctx.font = `bold ${Math.round(h * 0.24)}px "Arial Narrow", Impact, sans-serif`;
    ctx.fillText(opts.title, w / 2, h * 0.53);
    ctx.font = `600 ${Math.round(h * 0.1)}px "Courier New", monospace`;
    const lines = opts.lines ?? [];
    lines.forEach((line, i) => {
        ctx.fillText(line, w / 2, h * 0.72 + i * h * 0.13);
    });
    if (opts.accent) {
        ctx.strokeStyle = opts.accent;
        ctx.lineWidth = 5;
        ctx.strokeRect(12, 34, w - 24, h - 68);
    }
    return finishCanvasTexture(canvas);
}
/** Estarcido militar (stencil) con fondo transparente para marcar cuerpos pintados. */
export function makeStencilTexture(text, color = '#e8c53a', sub) {
    const w = 512;
    const h = 128;
    const { canvas, ctx } = createCanvas(w);
    canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.font = `bold ${Math.round(h * 0.42)}px "Arial Narrow", Impact, sans-serif`;
    ctx.fillText(text, w / 2, h * 0.48);
    if (sub) {
        ctx.font = `600 ${Math.round(h * 0.2)}px "Courier New", monospace`;
        ctx.fillText(sub, w / 2, h * 0.8);
    }
    // Desgaste del estarcido: se borran motas aleatorias
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 1400; i++) {
        ctx.beginPath();
        ctx.arc(Math.random() * w, Math.random() * h, Math.random() * 2.6, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    return finishCanvasTexture(canvas);
}
/** Pantalla LCD de temporizador con dígitos de 7 segmentos. */
export function makeTimerDisplayTexture(digits = '00:07') {
    const w = 256;
    const h = 128;
    const { canvas, ctx } = createCanvas(w);
    canvas.height = h;
    ctx.fillStyle = '#1b2417';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#8ef06a';
    ctx.font = `bold ${Math.round(h * 0.6)}px "Courier New", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(digits, w / 2, h * 0.7);
    ctx.globalAlpha = 0.16;
    for (let y = 0; y < h; y += 4)
        ctx.fillRect(0, y, w, 1);
    ctx.globalAlpha = 1;
    return finishCanvasTexture(canvas);
}
/** Pantalla de teléfono usada como detonador improvisado. */
export function makePhoneScreenTexture() {
    const w = 256;
    const h = 448;
    const { canvas, ctx } = createCanvas(w);
    canvas.height = h;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#123049');
    grad.addColorStop(1, '#050b12');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e8f3ff';
    ctx.textAlign = 'center';
    ctx.font = `bold ${Math.round(h * 0.13)}px "Courier New", monospace`;
    ctx.fillText('00:03', w / 2, h * 0.34);
    ctx.font = `600 ${Math.round(h * 0.045)}px "Courier New", monospace`;
    ctx.fillStyle = '#ff5a4d';
    ctx.fillText('LLAMADA ENTRANTE', w / 2, h * 0.44);
    ctx.fillStyle = '#7fe08a';
    ctx.beginPath();
    ctx.arc(w / 2, h * 0.62, h * 0.05, 0, Math.PI * 2);
    ctx.fill();
    return finishCanvasTexture(canvas);
}
// --- Sprites para el sistema de partículas ---------------------------------------
/** Punto suave radial usado por chispas, brasas y destellos. */
export function makeSparkSprite() {
    const size = 64;
    const { canvas, ctx } = createCanvas(size);
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.28, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.22)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return finishCanvasTexture(canvas, false);
}
/** Bocanada de humo volumétrica con estructura fbm. */
export function makeSmokeSprite() {
    const size = 128;
    const { canvas, ctx } = createCanvas(size);
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const nx = (x / size - 0.5) * 2;
            const ny = (y / size - 0.5) * 2;
            const d = Math.hypot(nx, ny);
            const turb = fbm((x / size) * 5, (y / size) * 5, 5, 4);
            const edge = clamp01(1 - d * (0.86 + turb * 0.5));
            const a = clamp01(edge ** 1.7 * (0.55 + turb * 0.75));
            const o = (y * size + x) * 4;
            img.data[o] = 255;
            img.data[o + 1] = 255;
            img.data[o + 2] = 255;
            img.data[o + 3] = Math.round(a * 255);
        }
    }
    ctx.putImageData(img, 0, 0);
    return finishCanvasTexture(canvas, false);
}
