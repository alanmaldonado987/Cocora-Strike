// client/js/world/calle72Roundabout.js
// Parche quirúrgico incremental para la intersección de la Calle 72 con Avenida del Río (Zona Sur del Gran Malecón):
// 1. Glorieta circular plana pisable a nivel (Y = +0.012 m sobre asfalto, sin collider sólido) con la bandera de Barranquilla
//    (anillo rojo, anillo amarillo, círculo verde y estrella blanca de 8 puntas) + topes amarillo/negro e hitos naranjas.
// 2. Isletas de urbanismo táctico:
//    - Acceso Sur (Avenida del Río): isleta triangular verde + topes/hitos + triángulos blancos de CEDA EL PASO.
//    - Acceso Norte (Avenida del Río): isleta amarilla + topes/hitos + franja peatonal azul con bordes punteados blancos +
//      cebra blanca + separador central con achurado diagonal amarillo curvo.
// 3. Apertura y conexión vial completa del ramal perpendicular de doble sentido de la Calle 72 hacia el Oeste:
//    isleta triangular roja + topes/hitos + triángulos de CEDA EL PASO + cebra + esquinas curvas con adoquines radiales
//    (gris, beige y terracota), rejillas de alcantarilla, señales verticales CEDA EL PASO, alumbrado y remate curvo de cerca.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CALLE72_ARM, CALLE72_CENTER_CX } from '/shared/map/maleconSouthLayout.js';

const SQRT1_2 = Math.SQRT1_2;

function corridorToWorld(cx, cz) {
  return [(cx - cz) * SQRT1_2, (cx + cz) * SQRT1_2];
}

function sampleRoadCz(profile, cx) {
  if (!profile?.length) return (cx / 280) * 11.8;
  if (cx <= profile[0][0]) return profile[0][1];
  const last = profile[profile.length - 1];
  if (cx >= last[0]) return last[1];
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i];
    const b = profile[i + 1];
    if (cx >= a[0] && cx <= b[0]) {
      const t = (cx - a[0]) / Math.max(1e-4, b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return 0;
}

/** Textura Canvas 512x512 de la glorieta plana con la Bandera de Barranquilla y estrella blanca de 8 puntas. */
function makeBarranquillaFlagRoundaboutTexture() {
  if (typeof document === 'undefined') return null;
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) return null;
  const half = s * 0.5;

  // Borde perimetral amarillo fino + Anillo exterior Rojo
  g.fillStyle = '#facc15';
  g.beginPath();
  g.arc(half, half, half - 2, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = '#d6382e';
  g.beginPath();
  g.arc(half, half, half * 0.96, 0, Math.PI * 2);
  g.fill();

  // Anillo intermedio Amarillo
  g.fillStyle = '#f5c223';
  g.beginPath();
  g.arc(half, half, half * 0.65, 0, Math.PI * 2);
  g.fill();

  // Círculo interior Verde
  g.fillStyle = '#2fa866';
  g.beginPath();
  g.arc(half, half, half * 0.36, 0, Math.PI * 2);
  g.fill();

  // Estrella blanca de 8 puntas en el centro
  g.fillStyle = '#ffffff';
  g.beginPath();
  const points = 8;
  const outerR = half * 0.22;
  const innerR = half * 0.095;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = (i / (points * 2)) * Math.PI * 2 - Math.PI * 0.5;
    const px = half + Math.cos(ang) * r;
    const py = half + Math.sin(ang) * r;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Textura Canvas 1024x1024 de toda la losa asfáltica de la intersección Calle 72 x Avenida del Río:
 * cubre lx ∈ [-46 .. +34 m] (80 m Norte-Sur) y lz ∈ [-7.4 .. +34.6 m] (42 m Este-Oeste incluyendo boca Calle 72).
 */
function makeIntersectionAsphaltTexture() {
  if (typeof document === 'undefined') return null;
  const W = 1024;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;

  // Mapeo mundo local (lx en [-46..+34], lz en [-7.4..+34.6]) -> píxeles Canvas (u -> lz, v -> lx)
  // En PlaneGeometry rotada -PI/2 en X: local X -> U (0..W), local Z -> V (0..H)
  const lxMin = -46;
  const lxSpan = 80;
  const lzMin = -7.4;
  const lzSpan = 42;
  const toX = (lx) => ((lx - lxMin) / lxSpan) * W;
  const toY = (lz) => ((lz - lzMin) / lzSpan) * H;

  // Fondo asfalto unificado
  g.fillStyle = '#484c52';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 2400; i++) {
    g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.045)';
    g.fillRect((i * 97) % W, (i * 151) % H, 3, 3);
  }

  // Helper para dibujar triángulos huecos blancos de CEDA EL PASO apuntando en dirección (dx, dz)
  const drawYieldTriangle = (cx, cz, dirX, dirZ, len = 2.5, halfBase = 0.85) => {
    const px = -dirZ;
    const pz = dirX;
    const tip = [toX(cx + dirX * len * 0.55), toY(cz + dirZ * len * 0.55)];
    const b1 = [toX(cx - dirX * len * 0.45 + px * halfBase), toY(cz - dirZ * len * 0.45 + pz * halfBase)];
    const b2 = [toX(cx - dirX * len * 0.45 - px * halfBase), toY(cz - dirZ * len * 0.45 - pz * halfBase)];
    g.strokeStyle = '#f1f5f9';
    g.lineWidth = 4.5;
    g.beginPath();
    g.moveTo(tip[0], tip[1]);
    g.lineTo(b1[0], b1[1]);
    g.lineTo(b2[0], b2[1]);
    g.closePath();
    g.stroke();
  };

  // Helper para flechas blancas direccionales
  const drawArrow = (cx, cz, dirX, dirZ, len = 2.8) => {
    const px = -dirZ;
    const pz = dirX;
    g.strokeStyle = '#eef2f6';
    g.fillStyle = '#eef2f6';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(toX(cx - dirX * len * 0.45), toY(cz - dirZ * len * 0.45));
    g.lineTo(toX(cx + dirX * len * 0.25), toY(cz + dirZ * len * 0.25));
    g.stroke();
    g.beginPath();
    g.moveTo(toX(cx + dirX * len * 0.55), toY(cz + dirZ * len * 0.55));
    g.lineTo(toX(cx + dirX * len * 0.12 + px * 0.55), toY(cz + dirZ * len * 0.12 + pz * 0.55));
    g.lineTo(toX(cx + dirX * len * 0.12 - px * 0.55), toY(cz + dirZ * len * 0.12 - pz * 0.55));
    g.closePath();
    g.fill();
  };

  // 1. Anillo guía discontinuo alrededor de la glorieta central (r ≈ 8.2 m)
  g.strokeStyle = 'rgba(241,245,249,0.75)';
  g.lineWidth = 3;
  g.setLineDash([12, 10]);
  g.beginPath();
  g.ellipse(toX(0), toY(0), (8.6 / lxSpan) * W, (8.6 / lzSpan) * H, 0, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);

  // Flechas de circulación antihoraria alrededor de la glorieta
  drawArrow(6.8, -3.5, -1, 0, 2.5);
  drawArrow(-6.8, 3.8, 1, 0, 2.5);
  drawArrow(3.5, 7.2, 0.7, -0.7, 2.4);
  drawArrow(-3.8, -4.8, -0.8, 0.5, 2.4);

  // 2. ACCESO SUR (lx > 0, Rotonda 1.jpeg): Isleta canalizadora VERDE + línea de detención + triángulos CEDA EL PASO
  const drawPoly = (pts, fill, stroke = '#facc15', lw = 3.5) => {
    g.fillStyle = fill;
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.beginPath();
    pts.forEach(([x, z], idx) => {
      if (idx === 0) g.moveTo(toX(x), toY(z));
      else g.lineTo(toX(x), toY(z));
    });
    g.closePath();
    g.fill();
    if (stroke) g.stroke();
  };

  // Isleta canalizadora triangular/trapezoidal VERDE en Acceso Sur (lx = +9.2 .. +26.5)
  drawPoly(
    [
      [9.4, -0.9],
      [9.4, 2.2],
      [26.5, 1.3],
      [26.5, -0.3]
    ],
    '#2db870'
  );

  // Líneas de carril, doble línea amarilla de empalme Sur y CEDA EL PASO en Acceso Sur
  g.strokeStyle = '#facc15';
  g.lineWidth = 3.2;
  g.beginPath();
  // (en el eje y en los carriles de la avenida que sigue, ±0.16 y ±3.55: maleconSouthFeatures.js, sin escalón al empalmar)
  g.moveTo(toX(26.5), toY(-0.16));
  g.lineTo(toX(34.0), toY(-0.16));
  g.moveTo(toX(26.5), toY(0.16));
  g.lineTo(toX(34.0), toY(0.16));
  g.stroke();

  g.strokeStyle = '#f1f5f9';
  g.lineWidth = 3.2;
  g.setLineDash([12, 10]);
  g.beginPath();
  g.moveTo(toX(10.2), toY(-3.55));
  g.lineTo(toX(34.0), toY(-3.55));
  g.moveTo(toX(10.5), toY(3.55));
  g.lineTo(toX(34.0), toY(3.55));
  g.stroke();

  g.setLineDash([10, 8]);
  g.lineWidth = 4.5;
  g.beginPath();
  g.moveTo(toX(9.6), toY(-6.8));
  g.lineTo(toX(9.6), toY(-1.0));
  g.stroke();
  g.setLineDash([]);

  drawYieldTriangle(13.2, -2.3, -1, 0);
  drawYieldTriangle(13.2, -5.2, -1, 0);

  // 3. ACCESO NORTE (lx < 0, Rotonda 2.jpeg): Isleta AMARILLA + franja peatonal AZUL + cebra blanca + achurado amarillo
  drawPoly(
    [
      [-9.5, -0.8],
      [-9.5, 3.6],
      [-19.2, 3.2],
      [-19.2, -0.6]
    ],
    '#f5b819'
  );

  // Triángulos CEDA EL PASO entrada Norte -> Sur (lz ∈ [3.8 .. 7.2])
  g.strokeStyle = '#f1f5f9';
  g.setLineDash([10, 8]);
  g.lineWidth = 4.5;
  g.beginPath();
  g.moveTo(toX(-9.6), toY(3.8));
  g.lineTo(toX(-9.6), toY(7.4));
  g.stroke();
  g.setLineDash([]);
  drawYieldTriangle(-13.0, 5.5, 1, 0);

  // Franja peatonal transversal continua AZUL (#2b95d6) con bordes punteados blancos (lx = -20.2 .. -23.0)
  drawPoly(
    [
      [-20.2, -7.0],
      [-20.2, 7.6],
      [-23.0, 7.6],
      [-23.0, -7.0]
    ],
    '#2b95d6',
    null,
    0
  );
  g.strokeStyle = '#ffffff';
  g.lineWidth = 3.5;
  g.setLineDash([8, 8]);
  g.beginPath();
  g.moveTo(toX(-20.2), toY(-7.0));
  g.lineTo(toX(-20.2), toY(7.6));
  g.moveTo(toX(-23.0), toY(-7.0));
  g.lineTo(toX(-23.0), toY(7.6));
  g.stroke();
  g.setLineDash([]);

  // Cebra peatonal blanca (lx = -23.6 .. -27.2)
  g.fillStyle = '#f8fafc';
  for (let z = -6.4; z <= 6.8; z += 1.35) {
    const x0 = toX(-27.2);
    const x1 = toX(-23.6);
    const y0 = toY(z);
    const y1 = toY(z + 0.75);
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
  }

  // Separador central con achurado diagonal amarillo hacia el Norte (lx = -28.4 .. -45.0)
  const hatchPoly = [
    [-28.4, -0.9],
    [-28.4, 2.2],
    [-45.0, 1.2],
    [-45.0, -0.7]
  ];
  drawPoly(hatchPoly, 'rgba(234,179,8,0.18)', '#facc15', 3.5);
  g.strokeStyle = '#facc15';
  g.lineWidth = 4;
  for (let x = -44; x <= -29; x += 2.0) {
    g.beginPath();
    g.moveTo(toX(x), toY(-0.7));
    g.lineTo(toX(x + 1.3), toY(1.8));
    g.stroke();
  }
  drawArrow(-33.0, -3.5, -1, 0, 2.6);
  drawArrow(-33.0, -5.6, -1, 0, 2.6);
  drawArrow(-33.0, 4.6, 1, 0, 2.6);

  // Líneas discontinuas blancas de carril en Acceso Norte (empalme limpio hacia el Norte)
  g.strokeStyle = '#f1f5f9';
  g.lineWidth = 3.2;
  g.setLineDash([12, 10]);
  g.beginPath();
  g.moveTo(toX(-46.0), toY(-3.5));
  g.lineTo(toX(-28.0), toY(-3.5));
  g.moveTo(toX(-19.5), toY(-3.5));
  g.lineTo(toX(-10.2), toY(-3.5));
  g.moveTo(toX(-46.0), toY(3.8));
  g.lineTo(toX(-28.0), toY(3.8));
  g.stroke();
  g.setLineDash([]);

  // 4. ACCESO OESTE — RAMAL CALLE 72 (lz > +9.5, Rotonda 1.jpeg y Rotonda 3.jpeg): Isleta ROJA + CEDA EL PASO + cebra
  drawPoly(
    [
      [-1.1, 10.2],
      [1.4, 10.2],
      [0.7, 23.2],
      [-0.6, 23.2]
    ],
    '#dc483a'
  );

  // Carriles de entrada desde Calle 72 hacia la glorieta (lx ∈ [1.5 .. 7.8], viniendo de +lz hacia 0)
  g.strokeStyle = '#f1f5f9';
  g.lineWidth = 3.2;
  g.setLineDash([10, 9]);
  g.beginPath();
  g.moveTo(toX(4.5), toY(11.0));
  g.lineTo(toX(4.5), toY(34.0));
  g.moveTo(toX(-4.5), toY(11.0));
  g.lineTo(toX(-4.5), toY(34.0));
  g.stroke();

  // Línea transversal de detención en boca de Calle 72
  g.lineWidth = 4.5;
  g.beginPath();
  g.moveTo(toX(1.6), toY(10.4));
  g.lineTo(toX(7.8), toY(10.4));
  g.stroke();
  g.setLineDash([]);

  // Dos triángulos blancos grandes de CEDA EL PASO en los carriles de Calle 72 (Rotonda 3.jpeg)
  drawYieldTriangle(3.0, 14.2, 0, -1);
  drawYieldTriangle(6.1, 14.2, 0, -1);

  // Flechas de salida hacia Calle 72 Oeste (lx < 0)
  drawArrow(-3.0, 17.5, 0, 1, 2.6);
  drawArrow(-6.0, 17.5, 0, 1, 2.6);

  // Paso peatonal tipo cebra en el brazo de la Calle 72 (lz = 24.4 .. 28.0)
  g.fillStyle = '#f8fafc';
  for (let x = -7.4; x <= 7.0; x += 1.45) {
    const x0 = toX(x);
    const x1 = toX(x + 0.8);
    const y0 = toY(24.4);
    const y1 = toY(28.0);
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Textura Canvas 256x256 de adoquines tricolor (beige arena, gris grafito y acento terracota) para esquinas curvas. */
function makeRadialCornerPaverTexture() {
  if (typeof document === 'undefined') return null;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) return null;

  g.fillStyle = '#3f4247';
  g.fillRect(0, 0, s, s);
  const cols = 4;
  const rows = 8;
  const cw = s / cols;
  const rh = s / rows;
  for (let r = 0; r < rows; r++) {
    const shift = (r % 2) * (cw * 0.5);
    const isTerracotta = r === 2 || r === 6;
    for (let col = -1; col <= cols; col++) {
      const isBeige = (r + col) % 2 === 0;
      g.fillStyle = isTerracotta ? '#b96955' : isBeige ? '#d8c39e' : '#585c62';
      g.fillRect(col * cw + shift + 2, r * rh + 2, cw - 4, rh - 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.4, 0.7);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Textura Canvas 128x128 para la señal triangular reglamentaria colombiana de CEDA EL PASO (triángulo invertido). */
function makeYieldSignTexture() {
  if (typeof document === 'undefined') return null;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) return null;

  g.clearRect(0, 0, s, s);
  // Triángulo invertido (base arriba, vértice abajo) con borde rojo ancho y centro blanco
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#dc2626';
  g.lineWidth = 14;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(10, 14);
  g.lineTo(118, 14);
  g.lineTo(64, 114);
  g.closePath();
  g.fill();
  g.stroke();

  g.fillStyle = '#111827';
  g.font = 'bold 16px sans-serif';
  g.textAlign = 'center';
  g.fillText('CEDA', 64, 38);
  g.fillText('EL', 64, 56);
  g.fillText('PASO', 64, 74);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Textura Canvas 128x64 para rejillas metálicas rectangulares de alcantarilla junto al sardinel. */
function makeDrainGrateTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#9ca3af';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#374151';
  g.fillRect(6, 6, 116, 52);
  g.fillStyle = '#0f172a';
  for (let x = 12; x < 114; x += 10) {
    for (let y = 10; y < 52; y += 22) {
      g.fillRect(x, y, 6, 18);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Construye quirúrgicamente la intersección de la Calle 72 con Avenida del Río y su ramal oeste de doble sentido.
 */
export function buildCalle72Intersection(parentGroup, data, paverMat, curbMat, fencePostGeo, fencePostMat, fenceWireGeo, fenceWireMat) {
  const profile = data.roadProfile;
  // Pegada al Puente del Caño La Campiña (shared/map/maleconSouthLayout.js, el mismo centro que usa el servidor)
  const centerCx = CALLE72_CENTER_CX;
  const centerCz = sampleRoadCz(profile, centerCx);
  const czBefore = sampleRoadCz(profile, centerCx - 20);
  const czAfter = sampleRoadCz(profile, centerCx + 20);
  const slopeAng = Math.atan2(czAfter - czBefore, 40);
  const baseRotY = (data.corridorRotY || -Math.PI / 4) - slopeAng;
  const [wx0, wz0] = corridorToWorld(centerCx, centerCz);

  const root = new THREE.Group();
  root.name = 'Calle72_Roundabout_Intersection';
  // Y = 0.296 m: 100% a ras/pisable bajo ciclorruta (0.33 m) y bordillos (0.36 m), cubriendo limpiamente las líneas viejas del GLB
  root.position.set(wx0, 0.296, wz0);
  root.rotation.y = baseRotY;

  // 1. Losa asfáltica en forma de "T" con abanicos curvos (80 m Norte-Sur + boca ensanchada de Calle 72, 0 invasión a potreros)
  // En Shape 2D antes de rotateX(-PI/2): shapeX = lx, shapeY = -lz
  const lxMin = -46;
  const lxSpan = 80;
  const lzMin = -7.4;
  const lzSpan = 42;
  const filletR = 9.35;
  const tShape = new THREE.Shape();
  tShape.moveTo(-46, 7.15); // Borde Este Norte (lz = -7.15)
  tShape.lineTo(34, 7.15); // Borde Este Sur (lz = -7.15)
  tShape.lineTo(34, -7.25); // Borde Oeste Sur (lz = +7.25)
  tShape.lineTo(8.35 + filletR, -7.25);
  // Arco curvo esquina Suroeste hacia Calle 72: centro (17.7, -16.6), de +PI/2 a PI
  tShape.absarc(8.35 + filletR, -(7.25 + filletR), filletR, Math.PI * 0.5, Math.PI, false);
  tShape.lineTo(8.35, -34.6); // Borde Sur de Calle 72 Oeste
  tShape.lineTo(-8.35, -34.6); // Boca Oeste de Calle 72 (lz = +34.6)
  tShape.lineTo(-8.35, -(7.25 + filletR));
  // Arco curvo esquina Noroeste de vuelta a Av. del Río: centro (-17.7, -16.6), de 0 a +PI/2
  tShape.absarc(-(8.35 + filletR), -(7.25 + filletR), filletR, 0, Math.PI * 0.5, false);
  tShape.lineTo(-46, -7.25);
  tShape.closePath();

  const interGeo = new THREE.ShapeGeometry(tShape, 20);
  interGeo.rotateX(-Math.PI / 2);
  interGeo.translate(0, 0.005, 0);
  const interPos = interGeo.attributes.position;
  const interUv = new Float32Array(interPos.count * 2);
  for (let i = 0; i < interPos.count; i++) {
    const vx = interPos.getX(i);
    const vz = interPos.getZ(i);
    interUv[i * 2] = (vx - lxMin) / lxSpan;
    interUv[i * 2 + 1] = 1 - (vz - lzMin) / lzSpan;
  }
  interGeo.setAttribute('uv', new THREE.BufferAttribute(interUv, 2));
  interGeo.computeVertexNormals();

  const interMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: makeIntersectionAsphaltTexture(),
    roughness: 0.88,
    metalness: 0.04
  });
  const interMesh = new THREE.Mesh(interGeo, interMat);
  interMesh.receiveShadow = true;
  root.add(interMesh);

  // 2. Extensión del ramal perpendicular oeste de doble sentido de la Calle 72 (lz = +34.5 .. fin del ramal, ancho 16.4 m)
  const westRoadLen = CALLE72_ARM.roadEndLz - 34.5;
  const westRoadGeo = new THREE.PlaneGeometry(16.4, westRoadLen);
  westRoadGeo.rotateX(-Math.PI / 2);
  westRoadGeo.rotateY(0);
  const westRoadMat = new THREE.MeshStandardMaterial({ color: '#484c52', roughness: 0.88, metalness: 0.04 });
  const westRoad = new THREE.Mesh(westRoadGeo, westRoadMat);
  westRoad.position.set(0, 0.003, 34.5 + westRoadLen * 0.5);
  westRoad.receiveShadow = true;
  root.add(westRoad);

  // Doble línea amarilla central y líneas discontinuas blancas a lo largo de la extensión oeste de la Calle 72
  const yellowStripMat = new THREE.MeshBasicMaterial({ color: '#facc15' });
  const whiteStripMat = new THREE.MeshBasicMaterial({ color: '#f1f5f9' });
  for (const xOff of [-0.18, 0.18]) {
    const yl = new THREE.Mesh(new THREE.PlaneGeometry(0.14, westRoadLen - 2), yellowStripMat);
    yl.rotation.x = -Math.PI / 2;
    yl.position.set(xOff, 0.012, 35.5 + (westRoadLen - 2) * 0.5);
    root.add(yl);
  }
  const dashGeo = new THREE.PlaneGeometry(0.14, 2.4);
  dashGeo.rotateX(-Math.PI / 2);
  for (let z = 37; z < CALLE72_ARM.roadEndLz - 2.5; z += 5.5) {
    for (const xOff of [-4.1, 4.1]) {
      const d = new THREE.Mesh(dashGeo, whiteStripMat);
      d.position.set(xOff, 0.012, z);
      root.add(d);
    }
  }

  // 3. GLORIETA PLANA PISABLE A NIVEL (Bandera de Barranquilla, Y = +0.014 m sobre el asfalto, SIN collider sólido)
  const flagGeo = new THREE.CircleGeometry(5.45, 48);
  flagGeo.rotateX(-Math.PI / 2);
  const flagMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: makeBarranquillaFlagRoundaboutTexture(),
    roughness: 0.78,
    metalness: 0.04
  });
  const flagDisk = new THREE.Mesh(flagGeo, flagMat);
  flagDisk.position.set(0, 0.014, 0.4);
  flagDisk.receiveShadow = true;
  root.add(flagDisk);

  // 4. Topes bajos amarillo/negro + Hitos tubulares reflectivos naranjas (2 InstancedMesh, sin colliders bloqueantes)
  const curbBlocks = []; // { x, z, yaw }
  const bollards = []; // { x, z }

  // Helper para poblar topes e hitos a lo largo de un segmento (x0,z0) -> (x1,z1)
  const addEdgeTactical = (x0, z0, x1, z1, blockStep = 1.15, bollardStep = 2.6) => {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    const nB = Math.max(1, Math.floor(dist / blockStep));
    for (let i = 0; i < nB; i++) {
      const t = (i + 0.5) / nB;
      curbBlocks.push({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, yaw });
    }
    const nP = Math.max(1, Math.floor(dist / bollardStep));
    for (let i = 0; i <= nP; i++) {
      const t = i / Math.max(1, nP);
      bollards.push({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t });
    }
  };

  // Perímetro circular de la glorieta (24 topes + 14 hitos naranjas)
  const R_RING = 5.38;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    curbBlocks.push({
      x: Math.cos(a) * R_RING,
      z: 0.4 + Math.sin(a) * R_RING,
      yaw: -a
    });
  }
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    bollards.push({
      x: Math.cos(a) * (R_RING - 0.08),
      z: 0.4 + Math.sin(a) * (R_RING - 0.08)
    });
  }

  // Isleta VERDE (Acceso Sur)
  addEdgeTactical(9.6, -0.8, 26.2, -0.25, 1.25, 3.2);
  addEdgeTactical(9.6, 2.1, 26.2, 1.25, 1.25, 3.2);
  addEdgeTactical(9.6, -0.8, 9.6, 2.1, 1.0, 2.8);

  // Isleta AMARILLA (Acceso Norte)
  addEdgeTactical(-9.6, -0.7, -19.0, -0.55, 1.25, 3.0);
  addEdgeTactical(-9.6, 3.5, -19.0, 3.15, 1.25, 3.0);
  addEdgeTactical(-19.0, -0.55, -19.0, 3.15, 1.1, 3.5);

  // Isleta ROJA (Acceso Oeste — Calle 72)
  addEdgeTactical(-1.05, 10.4, -0.55, 23.0, 1.25, 3.2);
  addEdgeTactical(1.35, 10.4, 0.65, 23.0, 1.25, 3.2);
  addEdgeTactical(-1.05, 10.4, 1.35, 10.4, 1.0, 2.2);

  // Geometría de tope bajo amarillo/negro
  const blockParts = [
    (() => {
      const g = new THREE.BoxGeometry(0.18, 0.075, 0.66);
      g.translate(0, 0.038, 0);
      return g;
    })()
  ];
  const blockGeo = mergeGeometries(blockParts, false);
  for (const g of blockParts) g.dispose();
  const blockMat = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.65 });
  const blockInst = new THREE.InstancedMesh(blockGeo, blockMat, curbBlocks.length);
  const dummy = new THREE.Object3D();
  const cYellow = new THREE.Color('#facc15');
  const cDark = new THREE.Color('#1f2937');
  for (let i = 0; i < curbBlocks.length; i++) {
    const b = curbBlocks[i];
    dummy.position.set(b.x, 0.012, b.z);
    dummy.rotation.set(0, b.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    blockInst.setMatrixAt(i, dummy.matrix);
    blockInst.setColorAt(i, i % 2 === 0 ? cYellow : cDark);
  }
  blockInst.instanceMatrix.needsUpdate = true;
  if (blockInst.instanceColor) blockInst.instanceColor.needsUpdate = true;
  blockInst.frustumCulled = false;
  root.add(blockInst);

  // Geometría de hito tubular naranja con bandas reflectivas blancas
  const bolTex = (() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 128;
    const g = c.getContext('2d');
    if (!g) return null;
    g.fillStyle = '#ea580c';
    g.fillRect(0, 0, 32, 128);
    g.fillStyle = '#f8fafc';
    g.fillRect(0, 18, 32, 14);
    g.fillRect(0, 44, 32, 14);
    g.fillStyle = '#18181b';
    g.fillRect(0, 114, 32, 14);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const bolGeo = new THREE.CylinderGeometry(0.045, 0.055, 0.84, 8);
  bolGeo.translate(0, 0.42, 0);
  const bolMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: bolTex, roughness: 0.45 });
  const bolInst = new THREE.InstancedMesh(bolGeo, bolMat, bollards.length);
  for (let i = 0; i < bollards.length; i++) {
    dummy.position.set(bollards[i].x, 0.015, bollards[i].z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bolInst.setMatrixAt(i, dummy.matrix);
  }
  bolInst.instanceMatrix.needsUpdate = true;
  bolInst.frustumCulled = false;
  root.add(bolInst);

  // 5. Esquinas curvas radiales de acera (gris, beige y terracota) + andenes laterales del ramal oeste de Calle 72
  const radialMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: makeRadialCornerPaverTexture(),
    roughness: 0.86
  });

  // Esquina Suroeste (signX = +1) y Esquina Noroeste (signX = -1): arco anular tangente entre Av. del Río y Calle 72
  const cornerR = 9.5;
  const walkW = 3.0;
  for (const signX of [1, -1]) {
    const cornerGroup = new THREE.Group();
    const cxArc = signX * (8.3 + cornerR);
    const czArc = 7.15 + cornerR;

    // Franja anular curva de acera (ancho 3.0 m, radio interior 6.5 m a exterior 9.5 m) + sardinel curvo en el borde vial
    const arcWalkParts = [];
    const arcCurbParts = [];
    const ARC_SEGS = 16;
    for (let s = 0; s < ARC_SEGS; s++) {
      const t0 = (s / ARC_SEGS) * (Math.PI * 0.5);
      const t1 = ((s + 1) / ARC_SEGS) * (Math.PI * 0.5);
      const tm = (t0 + t1) * 0.5;
      const chordOuter = 2 * cornerR * Math.sin((t1 - t0) * 0.5) + 0.06;
      const rMid = cornerR - walkW * 0.5;
      const chordMid = 2 * rMid * Math.sin((t1 - t0) * 0.5) + 0.14;

      const wg = new THREE.BoxGeometry(walkW, 0.18, chordMid);
      wg.rotateY(-signX * tm);
      wg.translate(cxArc - signX * Math.cos(tm) * rMid, 0.04, czArc - Math.sin(tm) * rMid);
      arcWalkParts.push(wg);

      const cg = new THREE.BoxGeometry(0.34, 0.22, chordOuter);
      cg.rotateY(-signX * tm);
      cg.translate(cxArc - signX * Math.cos(tm) * cornerR, 0.05, czArc - Math.sin(tm) * cornerR);
      arcCurbParts.push(cg);
    }
    const mergedArcWalk = mergeGeometries(arcWalkParts, false);
    for (const g of arcWalkParts) g.dispose();
    const mergedArcCurb = mergeGeometries(arcCurbParts, false);
    for (const g of arcCurbParts) g.dispose();

    const fan = new THREE.Mesh(mergedArcWalk, radialMat);
    fan.receiveShadow = true;
    cornerGroup.add(fan);
    cornerGroup.add(new THREE.Mesh(mergedArcCurb, curbMat));

    // Andén recto lateral a lo largo del brazo oeste de la Calle 72 (lz = 16.65 .. 106.5 m, ancho 3.0 m) con UV escaladas para adoquín nítido
    const straightStartZ = 7.15 + cornerR;
    const straightLen = CALLE72_ARM.roadEndLz - straightStartZ;
    const swGeo = new THREE.BoxGeometry(walkW, 0.18, straightLen);
    const swUv = swGeo.attributes.uv;
    const swNorm = swGeo.attributes.normal;
    for (let uIdx = 0; uIdx < swUv.count; uIdx++) {
      if (Math.abs(swNorm.getY(uIdx)) > 0.5) {
        swUv.setXY(uIdx, swUv.getX(uIdx) * 1.1, swUv.getY(uIdx) * (straightLen / 3.2));
      }
    }
    swUv.needsUpdate = true;
    const sideWalk = new THREE.Mesh(swGeo, paverMat);
    sideWalk.position.set(signX * (8.3 + walkW * 0.5), 0.01, straightStartZ + straightLen * 0.5);
    sideWalk.receiveShadow = true;
    cornerGroup.add(sideWalk);

    // Sardinel recto de concreto a lo largo de la Calle 72
    const sideCurb = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, straightLen), curbMat);
    sideCurb.position.set(signX * 8.3, 0.02, straightStartZ + straightLen * 0.5);
    cornerGroup.add(sideCurb);

    root.add(cornerGroup);
  }

  // Remate suave de la cerca metálica perimetral siguiendo el borde exterior del arco (r = 6.45 m) hacia la Calle 72
  if (fencePostGeo && fencePostMat && fenceWireGeo && fenceWireMat) {
    const extraSegs = [];
    const span = 3.2;
    const fenceArcR = cornerR - walkW - 0.05; // 6.45 m
    for (const signX of [1, -1]) {
      const cxArc = signX * (8.3 + cornerR);
      const czArc = 7.15 + cornerR;
      const ARC_FENCE_STEPS = 4;
      for (let k = 0; k < ARC_FENCE_STEPS; k++) {
        const a0 = (k / ARC_FENCE_STEPS) * (Math.PI * 0.5);
        const a1 = ((k + 1) / ARC_FENCE_STEPS) * (Math.PI * 0.5);
        const x0 = cxArc - signX * Math.sin(a0) * fenceArcR;
        const z0 = czArc - Math.cos(a0) * fenceArcR;
        const x1 = cxArc - signX * Math.sin(a1) * fenceArcR;
        const z1 = czArc - Math.cos(a1) * fenceArcR;
        extraSegs.push({
          x: (x0 + x1) * 0.5,
          z: (z0 + z1) * 0.5,
          yaw: Math.atan2(x1 - x0, z1 - z0) + Math.PI * 0.5
        });
      }
      // Tramo recto hacia el oeste a lo largo de los nuevos andenes de la Calle 72
      for (let z = 7.15 + cornerR; z < CALLE72_ARM.fenceEndLz; z += span) {
        extraSegs.push({ x: signX * (8.3 + walkW + 0.05), z: z + span * 0.5, yaw: Math.PI * 0.5 });
      }
    }
    const ePost = new THREE.InstancedMesh(fencePostGeo, fencePostMat, extraSegs.length);
    const eWire = new THREE.InstancedMesh(fenceWireGeo, fenceWireMat, extraSegs.length);
    for (let i = 0; i < extraSegs.length; i++) {
      const s = extraSegs[i];
      dummy.position.set(s.x, 0.02, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      ePost.setMatrixAt(i, dummy.matrix);
      eWire.setMatrixAt(i, dummy.matrix);
    }
    ePost.instanceMatrix.needsUpdate = true;
    eWire.instanceMatrix.needsUpdate = true;
    ePost.frustumCulled = false;
    eWire.frustumCulled = false;
    root.add(ePost, eWire);
  }

  // 6. Rejillas metálicas rectangulares de alcantarilla incrustadas junto al sardinel (Rotonda 1, 2 y 3)
  const grateMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: makeDrainGrateTexture(),
    roughness: 0.65,
    metalness: 0.45
  });
  const grateGeo = new THREE.PlaneGeometry(1.45, 0.72);
  grateGeo.rotateX(-Math.PI / 2);
  for (const [gx, gz, gyaw] of [
    [-16.5, -6.6, 0],
    [15.0, -6.6, 0],
    [7.6, 13.5, Math.PI * 0.5],
    [-7.6, 13.5, Math.PI * 0.5]
  ]) {
    const gr = new THREE.Mesh(grateGeo, grateMat);
    gr.position.set(gx, 0.015, gz);
    gr.rotation.y = gyaw;
    root.add(gr);
  }

  // 7. Señales verticales triangulares reglamentarias de CEDA EL PASO (Rotonda 3.jpeg) + postes de alumbrado en Calle 72
  const poleMat = new THREE.MeshStandardMaterial({ color: '#d1d5db', roughness: 0.45, metalness: 0.55 });
  const poleGeo = new THREE.CylinderGeometry(0.038, 0.042, 2.4, 6);
  poleGeo.translate(0, 1.2, 0);
  // Cara impresa solo por delante (con DoubleSide, desde atrás se leía espejada «OSAP LE ADEC»); el dorso es lámina gris
  const yieldMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: makeYieldSignTexture(),
    alphaTest: 0.3,
    transparent: false,
    roughness: 0.4,
    side: THREE.FrontSide
  });
  const yieldBackMat = new THREE.MeshStandardMaterial({
    color: '#9ca3af',
    alphaMap: yieldMat.map,
    alphaTest: 0.3,
    roughness: 0.5,
    metalness: 0.5,
    side: THREE.FrontSide
  });
  const yieldPlateGeo = new THREE.PlaneGeometry(0.76, 0.76);
  const yieldBackGeo = yieldPlateGeo.clone();
  yieldBackGeo.rotateY(Math.PI);
  // El dorso se refleja en U: el triángulo invertido queda en el mismo sitio que el del frente
  const backUv = yieldBackGeo.attributes.uv;
  for (let i = 0; i < backUv.count; i++) backUv.setX(i, 1 - backUv.getX(i));
  backUv.needsUpdate = true;

  // Esquina de incorporación desde Calle 72 (Rotonda 3.jpeg) + entradas Norte y Sur. La cara mira hacia los carros que
  // llegan a la glorieta: por la Calle 72 vienen hacia -lz (cara a +lz), por el sur hacia -lx (cara a +lx) y por el
  // norte hacia +lx (cara a -lx)
  for (const [sx, sz, syaw] of [
    [9.1, 11.4, 0],
    [10.2, -7.2, Math.PI * 0.5],
    [-10.2, 7.9, -Math.PI * 0.5]
  ]) {
    const sg = new THREE.Group();
    sg.position.set(sx, 0.08, sz);
    sg.rotation.y = syaw;
    sg.add(new THREE.Mesh(poleGeo, poleMat));
    const pl = new THREE.Mesh(yieldPlateGeo, yieldMat);
    pl.position.set(0, 2.35, 0.05);
    // «CEDA EL PASO»: en el mapa unido el Sur va reflejado y el cargador lo vuelve a reflejar (maleconLoader.js)
    pl.userData.mirrorText = true;
    sg.add(pl);
    const back = new THREE.Mesh(yieldBackGeo, yieldBackMat);
    back.position.set(0, 2.35, 0.04);
    back.userData.mirrorText = true;
    sg.add(back);
    root.add(sg);
  }

  // Postes de alumbrado público a lo largo del nuevo ramal oeste de la Calle 72
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: '#707780', roughness: 0.45, metalness: 0.7 });
  for (const z of [22, 48, 76, 100]) {
    for (const sideX of [-9.4, 9.4]) {
      const lg = new THREE.Group();
      lg.position.set(sideX, 0.08, z);
      lg.rotation.y = sideX > 0 ? Math.PI : 0;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.12, 6.2, 7), lampPoleMat);
      mast.position.y = 3.1;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.07, 1.8, 6), lampPoleMat);
      arm.rotation.z = 1.12;
      arm.position.set(-0.78, 6.5, 0);
      lg.add(mast, arm);
      root.add(lg);
    }
  }

  // Congelar matrices estáticas de toda la intersección para preservar 30+ FPS
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
  });

  parentGroup.add(root);
  return root;
}
