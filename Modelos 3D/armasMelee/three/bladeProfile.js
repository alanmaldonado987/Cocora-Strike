// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.
import * as THREE from 'three';
import Delaunator from '../delaunay.js';
/**
 * PERFIL LENTICULAR DE HOJA
 *
 * Convierte el perfil vectorial del catálogo en un cuerpo sólido con:
 *  - Sección transversal convexa (lente): el lomo conserva el grosor y el filo
 *    se afina hasta casi cero, sin biseles de caja ni caras planas pegadas.
 *  - Vaceo (fuller) como depresión real de la superficie, no como calcomanía.
 *  - Triangulación Delaunay con puntos interiores y "carriles" junto al filo,
 *    de modo que la curva de la sección sea suave y el filo quede limpio.
 *  - UV = caja envolvente de la hoja, compartidas con la textura de canvas
 *    (así temple, vaceo y grabados caen exactamente donde deben).
 *
 * Grupos de material: 0 = caras + lomo, 1 = filo (paredes con s > 0.5).
 */
export const BLADE_SLIM = 0.84;
export const FULLER_S = 0.42;
const CONTOUR_STEP = 0.0062;
const GRID_STEP = 0.0085;
const RAIL_OFFSETS = [0.0021, 0.0048, 0.0095];
const EDGE_HALF = 0.001;
const PROBE = 0.0008;
/** Ancho de la banda de bisel que resalta la línea de filo */
export const EDGE_BAND = 0.0055;
/** Sobre-espesor del bisel para que la línea de filo atrape luz propia */
const EDGE_RELIEF = 0.00055;
const profileCache = new Map();
const geometryCache = new Map();
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export function smoothstep(a, b, x) {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
}
/** Fuerza del vaceo a lo largo de la hoja (0 en guarda y punta) */
export function fullerWindow(v) {
    return smoothstep(0.08, 0.2, v) * (1 - smoothstep(0.58, 0.72, v));
}
/** Centros laterales de los vaceos (en u = 0 lomo … 1 filo) */
export function fullerCenters(config) {
    if (config.edge === 'double')
        return [0.5 - (FULLER_S / 2), 0.5 + (FULLER_S / 2)];
    return [config.spine === 'right' ? 1 - FULLER_S : FULLER_S];
}
function spanOf(poly, y) {
    let lo = Infinity;
    let hi = -Infinity;
    const n = poly.length;
    for (let i = 0; i < n; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
            const t = (y - a.y) / (b.y - a.y);
            const x = a.x + t * (b.x - a.x);
            if (x < lo)
                lo = x;
            if (x > hi)
                hi = x;
        }
    }
    return lo <= hi ? [lo, hi] : [0, 0];
}
function insidePolygon(poly, x, y) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i];
        const b = poly[j];
        if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x)
            inside = !inside;
    }
    return inside;
}
function distanceToPolygon(poly, x, y) {
    let best = Infinity;
    const n = poly.length;
    for (let i = 0; i < n; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        const abx = b.x - a.x;
        const aby = b.y - a.y;
        const l2 = abx * abx + aby * aby || 1e-12;
        const t = clamp01(((x - a.x) * abx + (y - a.y) * aby) / l2);
        const d = Math.hypot(a.x + abx * t - x, a.y + aby * t - y);
        if (d < best)
            best = d;
    }
    return best;
}
function outlineContour(config) {
    const w = config.width * BLADE_SLIM;
    const len = config.bladeLength;
    const tr = (x, y) => [x * w, y * len];
    const shape = new THREE.Shape();
    config.outline.forEach((raw, i) => {
        const cmd = raw;
        if (raw[0] === 'M' || raw[0] === 'L') {
            const [x, y] = tr(cmd[1], cmd[2]);
            if (i === 0 || raw[0] === 'M')
                shape.moveTo(x, y);
            else
                shape.lineTo(x, y);
        }
        else {
            const [cx, cy] = tr(cmd[1], cmd[2]);
            const [x, y] = tr(cmd[3], cmd[4]);
            shape.quadraticCurveTo(cx, cy, x, y);
        }
    });
    shape.closePath();
    const count = Math.max(120, Math.round(shape.getLength() / CONTOUR_STEP));
    const pts = shape.getSpacedPoints(count);
    pts.pop();
    if (THREE.ShapeUtils.area(pts) < 0)
        pts.reverse();
    // Centra la base de la hoja en x = 0 para que la guarda y la cacha queden alineadas
    const probe = spanOf(pts, len * 0.03);
    const shift = -(probe[0] + probe[1]) / 2;
    for (const p of pts)
        p.x += shift;
    return pts;
}
function edgeFromLateral(config, u) {
    if (config.edge === 'double')
        return Math.abs(2 * u - 1);
    return config.spine === 'right' ? 1 - u : u;
}
function lensCurve(config, s) {
    if (config.edge === 'double')
        return Math.pow(Math.max(0, 1 - Math.pow(s, 2.1)), 0.5);
    return Math.pow(Math.max(0, 1 - Math.pow(s, 2.6)), 0.55);
}
/** Semiespesor local: lente convexa + vaceo gaussiano dentro de su ventana */
export function halfThickness(config, s, v) {
    let h = 0.5 * config.thickness * lensCurve(config, s);
    if (config.features.includes('fuller')) {
        const groove = Math.exp(-Math.pow((s - FULLER_S) / 0.11, 2));
        h *= 1 - 0.38 * groove * fullerWindow(v);
    }
    return Math.max(EDGE_HALF, h);
}
export function getBladeProfile(config) {
    const hit = profileCache.get(config.id);
    if (hit)
        return hit;
    const contour = outlineContour(config);
    let minX = Infinity;
    let maxX = -Infinity;
    let tip = contour[0];
    for (const p of contour) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        if (p.y > tip.y)
            tip = p;
    }
    const width = Math.max(1e-4, maxX - minX);
    const height = Math.max(1e-4, tip.y);
    const uvOf = (x, y) => [clamp01((x - minX) / width), clamp01(y / height)];
    const span = (y) => spanOf(contour, Math.min(Math.max(y, PROBE), height - PROBE));
    const lateral = (x, y) => {
        const [lo, hi] = span(y);
        if (hi - lo > 1e-5)
            return clamp01((x - lo) / (hi - lo));
        return clamp01((x - minX) / width);
    };
    const edgeParam = (x, y) => edgeFromLateral(config, lateral(x, y));
    const contourS = new Float32Array(contour.length);
    for (let i = 0; i < contour.length; i++)
        contourS[i] = edgeParam(contour[i].x, contour[i].y);
    const inward = [];
    for (let i = 0; i < contour.length; i++) {
        const a = contour[(i - 1 + contour.length) % contour.length];
        const b = contour[(i + 1) % contour.length];
        const tx = b.x - a.x;
        const ty = b.y - a.y;
        const tl = Math.hypot(tx, ty) || 1;
        inward.push(new THREE.Vector2(-ty / tl, tx / tl));
    }
    const edgeChain = [];
    for (let i = 0; i < contour.length; i++)
        if (contourS[i] > 0.62)
            edgeChain.push(i);
    const profile = {
        config,
        contour,
        contourS,
        width,
        height,
        tip: tip.clone(),
        uvOf,
        span,
        edgeParam,
        inward,
        edgeChain,
    };
    profileCache.set(config.id, profile);
    return profile;
}
export function getBladeGeometry(config) {
    const hit = geometryCache.get(config.id);
    if (hit)
        return hit;
    const profile = getBladeProfile(config);
    const contour = profile.contour;
    const N = contour.length;
    // 1) Nube de puntos: contorno + carriles junto al filo + rejilla interior
    const pts = contour.map((p) => p.clone());
    for (let i = 0; i < N; i++) {
        const a = contour[(i - 1 + N) % N];
        const b = contour[(i + 1) % N];
        const tx = b.x - a.x;
        const ty = b.y - a.y;
        const tl = Math.hypot(tx, ty) || 1;
        const ix = -ty / tl;
        const iy = tx / tl;
        for (const d of RAIL_OFFSETS) {
            const qx = contour[i].x + ix * d;
            const qy = contour[i].y + iy * d;
            if (insidePolygon(contour, qx, qy) && distanceToPolygon(contour, qx, qy) > d * 0.6) {
                pts.push(new THREE.Vector2(qx, qy));
            }
        }
    }
    let minX = Infinity;
    let maxX = -Infinity;
    for (const p of contour) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
    }
    for (let x = minX + GRID_STEP * 0.5; x < maxX; x += GRID_STEP) {
        for (let y = GRID_STEP * 0.5; y < profile.height; y += GRID_STEP) {
            if (!insidePolygon(contour, x, y))
                continue;
            if (distanceToPolygon(contour, x, y) < GRID_STEP * 0.55)
                continue;
            pts.push(new THREE.Vector2(x, y));
        }
    }
    // 2) Triangulación Delaunay filtrada por el interior del contorno
    const coords = new Float64Array(pts.length * 2);
    pts.forEach((p, i) => {
        coords[i * 2] = p.x;
        coords[i * 2 + 1] = p.y;
    });
    const tri = new Delaunator(coords).triangles;
    const faces = [];
    for (let t = 0; t < tri.length; t += 3) {
        const a = tri[t];
        const b = tri[t + 1];
        const c = tri[t + 2];
        const A = pts[a];
        const B = pts[b];
        const C = pts[c];
        const area2 = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
        if (Math.abs(area2) < 1e-12)
            continue;
        if (!insidePolygon(contour, (A.x + B.x + C.x) / 3, (A.y + B.y + C.y) / 3))
            continue;
        if (area2 > 0)
            faces.push(a, b, c);
        else
            faces.push(a, c, b);
    }
    // 3) Atributos por vértice
    const nV = pts.length;
    const S = new Float32Array(nV);
    const Hh = new Float32Array(nV);
    const UV = new Float32Array(nV * 2);
    for (let i = 0; i < nV; i++) {
        const p = pts[i];
        const [u, v] = profile.uvOf(p.x, p.y);
        UV[i * 2] = u;
        UV[i * 2 + 1] = v;
        S[i] = i < N ? profile.contourS[i] : profile.edgeParam(p.x, p.y);
        Hh[i] = halfThickness(config, S[i], v);
    }
    // 4) Normales de cara por acumulación de triángulos (cara frontal)
    const acc = new Float64Array(nV * 3);
    for (let f = 0; f < faces.length; f += 3) {
        const a = faces[f];
        const b = faces[f + 1];
        const c = faces[f + 2];
        const e1x = pts[b].x - pts[a].x;
        const e1y = pts[b].y - pts[a].y;
        const e1z = Hh[b] - Hh[a];
        const e2x = pts[c].x - pts[a].x;
        const e2y = pts[c].y - pts[a].y;
        const e2z = Hh[c] - Hh[a];
        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;
        for (const k of [a, b, c]) {
            acc[k * 3] += nx;
            acc[k * 3 + 1] += ny;
            acc[k * 3 + 2] += nz;
        }
    }
    for (let i = 0; i < nV; i++) {
        const x = acc[i * 3];
        const y = acc[i * 3 + 1];
        const z = acc[i * 3 + 2];
        const l = Math.hypot(x, y, z);
        if (l > 1e-12) {
            acc[i * 3] = x / l;
            acc[i * 3 + 1] = y / l;
            acc[i * 3 + 2] = z / l;
        }
        else {
            acc[i * 3] = 0;
            acc[i * 3 + 1] = 0;
            acc[i * 3 + 2] = 1;
        }
    }
    // 5) Buffers: caras frontal y trasera + paredes (lomo y filo)
    const positions = [];
    const normals = [];
    const uvs = [];
    for (let i = 0; i < nV; i++) {
        positions.push(pts[i].x, pts[i].y, Hh[i]);
        normals.push(acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]);
        uvs.push(UV[i * 2], UV[i * 2 + 1]);
    }
    for (let i = 0; i < nV; i++) {
        positions.push(pts[i].x, pts[i].y, -Hh[i]);
        normals.push(acc[i * 3], acc[i * 3 + 1], -acc[i * 3 + 2]);
        uvs.push(UV[i * 2], UV[i * 2 + 1]);
    }
    const faceIdx = [];
    const edgeIdx = [];
    for (let f = 0; f < faces.length; f += 3) {
        const a = faces[f];
        const b = faces[f + 1];
        const c = faces[f + 2];
        faceIdx.push(a, b, c);
        faceIdx.push(a + nV, c + nV, b + nV);
    }
    for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const p0 = contour[i];
        const p1 = contour[j];
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = dy / len;
        const ny = -dx / len;
        const h0 = Hh[i];
        const h1 = Hh[j];
        const [u0, v0] = profile.uvOf(p0.x, p0.y);
        const [u1, v1] = profile.uvOf(p1.x, p1.y);
        const base = positions.length / 3;
        positions.push(p0.x, p0.y, h0, p0.x, p0.y, -h0, p1.x, p1.y, h1, p1.x, p1.y, -h1);
        normals.push(nx, ny, 0, nx, ny, 0, nx, ny, 0, nx, ny, 0);
        uvs.push(u0, v0, u0, v0, u1, v1, u1, v1);
        const target = Math.max(S[i], S[j]) > 0.5 ? edgeIdx : faceIdx;
        target.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    // 6) Banda de bisel sobre la línea de filo (grupo 2): resalta el corte con
    //    una arista estrecha, gruesa y pulida, en lugar de un borde de cero grosor.
    const bandIdx = [];
    const chain = profile.edgeChain;
    for (let k = 0; k < chain.length - 1; k++) {
        const i = chain[k];
        const j = chain[k + 1];
        if (Math.min(i, j) === 0 && Math.max(i, j) === contour.length - 1)
            continue; // salto de índice
        const a = contour[i];
        const b = contour[j];
        const ia = profile.inward[i];
        const ib = profile.inward[j];
        const za = Hh[i] + EDGE_RELIEF;
        const zb = Hh[j] + EDGE_RELIEF;
        const [ua, va] = profile.uvOf(a.x, a.y);
        const [ub, vb] = profile.uvOf(b.x, b.y);
        for (const side of [1, -1]) {
            const base = positions.length / 3;
            positions.push(a.x, a.y, side * za, a.x + ia.x * EDGE_BAND, a.y + ia.y * EDGE_BAND, side * (za * 0.72), b.x, b.y, side * zb, b.x + ib.x * EDGE_BAND, b.y + ib.y * EDGE_BAND, side * (zb * 0.72));
            normals.push(ia.x, ia.y, side, ia.x, ia.y, side, ib.x, ib.y, side, ib.x, ib.y, side);
            uvs.push(ua, va, ua, va, ub, vb, ub, vb);
            bandIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
    }
    geo.setIndex([...faceIdx, ...edgeIdx, ...bandIdx]);
    geo.addGroup(0, faceIdx.length, 0);
    geo.addGroup(faceIdx.length, edgeIdx.length, 1);
    geo.addGroup(faceIdx.length + edgeIdx.length, bandIdx.length, 2);
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    geometryCache.set(config.id, geo);
    return geo;
}
