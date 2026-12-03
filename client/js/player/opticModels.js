// client/js/player/opticModels.js
// Modelos 3D de las miras, por código y a tamaño real (metros). Cada una se reconoce por su SILUETA, como piden los
// shooters modernos: punto rojo = tubo redondo con tapas abatibles; réflex = ventana abierta trapezoidal muy baja;
// holográfica = caja rectangular con capucha; 1.5x/2x = prismas cortos abiertos; 2.5x/3x = prismas largos; 4x = cuerpo
// de aluminio con fibra óptica encima; nocturna = tubo grueso con iluminador IR; cazador 3-9x40 = tubo largo con
// campana, torretas y anillos altos. Sin marcas comerciales.
//
// Contrato (lo usa viewmodel.js): el ORIGEN del grupo está en el eje óptico, el frente hacia +Z (la boca) y +Y arriba.
// Con +Z al frente y +Y arriba (ejes de mano derecha), la DERECHA del tirador es -X: las perillas "a la derecha" van
// en x negativo y la palanca de la abrazadera (a la izquierda) en x positivo.
// userData.rear / userData.front = cuánto sobresale hacia atrás / adelante; userData.below = distancia del eje a la base
// que se apoya en el riel (la altura de montaje). Las de 1x y las abiertas llevan un vidrio con la retícula proyectada al
// infinito (reticleMaterial.js). Las geometrías se crean una vez por mira y se comparten entre copias.
import * as THREE from 'three';
import { createReticleGlass } from './reticleMaterial.js';

// ---------- materiales compartidos ----------
const MAT = {
  body: new THREE.MeshStandardMaterial({ color: '#25292d', roughness: 0.48, metalness: 0.55 }),
  bodyDark: new THREE.MeshStandardMaterial({ color: '#16191c', roughness: 0.55, metalness: 0.45 }),
  rubber: new THREE.MeshStandardMaterial({ color: '#0d0e0f', roughness: 0.95, metalness: 0 }),
  // Oculares: se ven por dentro al apuntar (las superficies de revolución solo tienen una cara)
  rubberIn: new THREE.MeshStandardMaterial({ color: '#0d0e0f', roughness: 0.95, metalness: 0, side: THREE.DoubleSide }),
  metal: new THREE.MeshStandardMaterial({ color: '#4b5258', roughness: 0.32, metalness: 0.82 }),
  // Interior del tubo: negro mate, sin brillos (al apuntar no hay reflejos raros)
  inner: new THREE.MeshBasicMaterial({ color: '#050506', side: THREE.DoubleSide }),
  lens: new THREE.MeshStandardMaterial({ color: '#0e2730', roughness: 0.06, metalness: 0.9, emissive: '#07323b', emissiveIntensity: 0.4 }),
  lensAmber: new THREE.MeshStandardMaterial({ color: '#3a2a0a', roughness: 0.08, metalness: 0.85, emissive: '#3b2606', emissiveIntensity: 0.35 }),
  lensNv: new THREE.MeshBasicMaterial({ color: '#2fd56f' }),
  irLens: new THREE.MeshStandardMaterial({ color: '#3a0d0d', roughness: 0.15, metalness: 0.6, emissive: '#ff2a1a', emissiveIntensity: 0.25 }),
  fiber: new THREE.MeshBasicMaterial({ color: '#58ff6a' }),
  glassViolet: new THREE.MeshBasicMaterial({ color: '#9b8cff', transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }),
  glassAmber: new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
  glassClear: new THREE.MeshBasicMaterial({ color: '#d7ecff', transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide }),
  glassGreen: new THREE.MeshBasicMaterial({ color: '#7fe0a8', transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide })
};

// ---------- geometría ----------
/** Superficie de revolución a lo largo de +Z: perfil [[z, radio], ...]. */
function latheZ(profile, segs = 24) {
  const g = new THREE.LatheGeometry(profile.map(([z, r]) => new THREE.Vector2(Math.max(0.0002, r), z)), segs);
  g.rotateX(Math.PI / 2);
  return g;
}

/** Caja con las aristas de su cara XY redondeadas, extruida a lo largo de Z y centrada. */
function roundedBox(w, h, d, r = 0.004) {
  const rr = Math.min(r, w * 0.45, h * 0.45);
  const hw = w / 2;
  const hh = h / 2;
  const s = new THREE.Shape();
  s.moveTo(-hw + rr, -hh);
  s.lineTo(hw - rr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  s.lineTo(hw, hh - rr);
  s.quadraticCurveTo(hw, hh, hw - rr, hh);
  s.lineTo(-hw + rr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  s.lineTo(-hw, -hh + rr);
  s.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  const bevel = Math.min(0.0015, d * 0.2);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -(d - bevel * 2) / 2);
  g.computeVertexNormals();
  return g;
}

/** Marco (contorno con ventana) extruido a lo largo de Z: outer/inner = [[x, y], ...] (sentido antihorario). */
function frame(outer, inner, d) {
  const s = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
  s.holes.push(new THREE.Path(inner.map(([x, y]) => new THREE.Vector2(x, y)).reverse()));
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  g.computeVertexNormals();
  return g;
}

const cylX = (r, len, segs = 14) => new THREE.CylinderGeometry(r, r, len, segs).rotateZ(Math.PI / 2);
const cylY = (r, len, segs = 14) => new THREE.CylinderGeometry(r, r, len, segs);
const cylZ = (r, len, segs = 20) => new THREE.CylinderGeometry(r, r, len, segs).rotateX(Math.PI / 2);
const disc = (r, segs = 24) => new THREE.CircleGeometry(r, segs);

function put(group, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.userData.isOptic = true;
  group.add(m);
  return m;
}

/** Abrazadera de riel (Picatinny) bajo la mira: base, mordaza y palanca o tornillo de apriete. */
function railClamp(g, below, len, { lever = 'qd', width = 0.026 } = {}) {
  const baseH = 0.008;
  put(g, roundedBox(width, baseH, len, 0.002), MAT.bodyDark, 0, -below + baseH / 2, 0);
  // Mordaza a la izquierda (+X)
  put(g, roundedBox(0.006, 0.009, len * 0.7, 0.0015), MAT.bodyDark, width / 2 + 0.002, -below + 0.004, 0);
  if (lever === 'qd') {
    put(g, roundedBox(0.005, 0.004, len * 0.55, 0.0015), MAT.metal, width / 2 + 0.006, -below + 0.006, 0, 0, -0.12, 0);
  } else {
    put(g, cylX(0.004, 0.008, 10), MAT.metal, width / 2 + 0.006, -below + 0.004, 0);
  }
}

/**
 * Micro punto rojo "a cuestas" (piggyback) sobre una óptica de aumento, como en las prismáticas de combate modernas:
 * placa, cuerpo bajo con botones y ventana trapezoidal con vidrio ámbar. `y` = cara de apoyo, `z` = centro.
 */
function microDot(g, y, z) {
  put(g, roundedBox(0.022, 0.004, 0.03, 0.0015), MAT.bodyDark, 0, y + 0.002, z);
  put(g, roundedBox(0.024, 0.007, 0.03, 0.002), MAT.body, 0, y + 0.0075, z - 0.002);
  for (const x of [-0.0125, 0.0125]) put(g, roundedBox(0.002, 0.003, 0.006, 0.0008), MAT.metal, x, y + 0.007, z + 0.004);
  const b = y + 0.011;
  const outer = [[-0.012, b], [0.012, b], [0.0095, b + 0.017], [-0.0095, b + 0.017]];
  const inner = [[-0.0095, b + 0.0015], [0.0095, b + 0.0015], [0.0074, b + 0.0145], [-0.0074, b + 0.0145]];
  put(g, frame(outer, inner, 0.007), MAT.body, 0, 0, z + 0.008, -0.12, 0, 0);
  put(g, new THREE.PlaneGeometry(0.017, 0.013), MAT.glassAmber, 0, b + 0.008, z + 0.0085, -0.12, 0, 0);
  // Emisor (punto rojo encendido) en el cuerpo, mirando al vidrio
  put(g, disc(0.0012, 10), MAT.irLens, 0, b + 0.0005, z - 0.006, -Math.PI / 2, 0, 0);
  return { y: b + 0.008, glass: [0.016, 0.012, b + 0.008, z + 0.0075] };
}

// ---------- miras ----------
const BUILDERS = {
  /** Punto rojo de tubo cerrado: Ø30 × 62 mm, tapas abatibles abiertas, perilla de brillo a la derecha. */
  red_dot(g) {
    const below = 0.036;
    const L = 0.062;
    put(g, latheZ([[-L / 2, 0.0165], [-L / 2 + 0.004, 0.0158], [L / 2 - 0.004, 0.0158], [L / 2, 0.0168]], 28), MAT.body);
    put(g, latheZ([[-L / 2 - 0.001, 0.0136], [L / 2 + 0.001, 0.0136]], 24), MAT.inner);
    // Montura baja (riser) bajo el tubo
    put(g, roundedBox(0.02, below - 0.022, 0.04, 0.003), MAT.body, 0, -0.0158 - (below - 0.024) / 2 + 0.002, 0);
    railClamp(g, below, 0.045);
    // Perilla de brillo (derecha) y tapa de la pila
    put(g, cylX(0.0085, 0.009, 16), MAT.body, -0.019, 0.001, 0.006);
    put(g, cylX(0.0062, 0.003, 12), MAT.metal, -0.0245, 0.001, 0.006);
    // Tapas abatibles abiertas y plegadas contra los lados del tubo: trasera a la derecha, delantera a la izquierda
    put(g, cylZ(0.0165, 0.0025, 22), MAT.rubber, -0.0185, 0, -L / 2 + 0.0135, 0, Math.PI / 2, 0);
    put(g, cylZ(0.0165, 0.0025, 22), MAT.rubber, 0.0185, 0, L / 2 - 0.0135, 0, Math.PI / 2, 0);
    const glass = put(g, disc(0.0135), MAT.glassViolet, 0, 0, L / 2 - 0.006);
    glass.rotation.y = Math.PI;
    return { below, rear: L / 2 + 0.006, front: L / 2 + 0.006, glass: [0.027, 0.027, 0, L / 2 - 0.008], reticle: 'dot' };
  },

  /** Réflex abierta (micro): ventana trapezoidal de ~25×20 mm sobre un cuerpo muy bajo, vidrio ámbar inclinado. */
  reflex(g) {
    const below = 0.02;
    const top = 0.012;
    const bot = -0.009;
    // Cuerpo bajo (emisor y pila) con los botones + / − a los lados
    put(g, roundedBox(0.03, 0.009, 0.044, 0.003), MAT.body, 0, bot - 0.0045, -0.002);
    put(g, roundedBox(0.026, below + bot - 0.009, 0.04, 0.002), MAT.bodyDark, 0, -below + (below + bot - 0.009) / 2, -0.002);
    put(g, roundedBox(0.003, 0.004, 0.008, 0.001), MAT.metal, 0.0155, bot - 0.004, 0.006);
    put(g, roundedBox(0.003, 0.004, 0.008, 0.001), MAT.metal, -0.0155, bot - 0.004, 0.006);
    // Capucha: marco trapezoidal (más ancho abajo) delante
    const outer = [[-0.016, bot], [0.016, bot], [0.0125, top + 0.004], [-0.0125, top + 0.004]];
    const inner = [[-0.0125, bot + 0.002], [0.0125, bot + 0.002], [0.0098, top], [-0.0098, top]];
    put(g, frame(outer, inner, 0.009), MAT.body, 0, 0, 0.012, -0.12, 0, 0);
    // Vidrio grueso inclinado con tinte ámbar
    put(g, new THREE.PlaneGeometry(0.023, 0.019), MAT.glassAmber, 0, 0.0015, 0.0125, -0.12, 0, 0);
    return { below, rear: 0.024, front: 0.018, glass: [0.022, 0.018, 0.0015, 0.0115], reticle: 'reflex' };
  },

  /** Holográfica: caja de ~95 mm con capucha alrededor de la ventana, botones atrás y tapa de pila al frente. */
  holo(g) {
    const below = 0.034;
    const L = 0.095;
    const wOut = 0.05;
    const hOut = 0.046;
    // Base/cuerpo inferior con la pila (de lado a lado bajo la ventana)
    put(g, roundedBox(0.04, 0.018, L, 0.004), MAT.body, 0, -0.0215, 0);
    railClamp(g, below, 0.07, { width: 0.03 });
    // Capucha: dos marcos (delante y detrás) unidos por el techo y las paredes
    const o = [[-wOut / 2, -0.014], [wOut / 2, -0.014], [wOut / 2, hOut - 0.016], [-wOut / 2, hOut - 0.016]];
    const i = [[-0.019, -0.0125], [0.019, -0.0125], [0.019, 0.0175], [-0.019, 0.0175]];
    put(g, frame(o, i, 0.006), MAT.body, 0, 0, L / 2 - 0.004);
    put(g, frame(o, i, 0.006), MAT.body, 0, 0, -0.012);
    put(g, roundedBox(wOut, 0.004, L / 2 + 0.008, 0.0015), MAT.body, 0, hOut - 0.018, L / 4 - 0.006);
    put(g, roundedBox(0.004, 0.032, L / 2 + 0.008, 0.0015), MAT.body, -wOut / 2 + 0.002, 0.002, L / 4 - 0.006);
    put(g, roundedBox(0.004, 0.032, L / 2 + 0.008, 0.0015), MAT.body, wOut / 2 - 0.002, 0.002, L / 4 - 0.006);
    // Bloque trasero con los botones
    put(g, roundedBox(0.034, 0.016, 0.03, 0.003), MAT.bodyDark, 0, -0.0215, -L / 2 + 0.015);
    for (const x of [-0.008, 0.008]) put(g, roundedBox(0.008, 0.007, 0.003, 0.001), MAT.rubber, x, -0.02, -L / 2 - 0.001);
    // Tapa de la pila al frente (cilindro transversal)
    put(g, cylX(0.007, 0.03, 14), MAT.metal, 0, -0.024, L / 2 - 0.002);
    // Dos vidrios casi transparentes
    put(g, new THREE.PlaneGeometry(0.038, 0.03), MAT.glassClear, 0, 0.0025, L / 2 - 0.004);
    put(g, new THREE.PlaneGeometry(0.038, 0.03), MAT.glassClear, 0, 0.0025, -0.012);
    return { below, rear: L / 2, front: L / 2, glass: [0.037, 0.029, 0.0025, L / 2 - 0.006], reticle: 'circle_dot', eyeBox: 0.03 };
  },

  /** 1.5x prismática compacta abierta: cuerpo cuadrado-redondeado de 70 mm, lente frontal mayor que la trasera. */
  x1_5(g) {
    return prism(g, { L: 0.07, w: 0.04, h: 0.038, rFront: 0.015, rRear: 0.0145, below: 0.038, reticle: 'cross_thin' });
  },

  /** 2x prismática abierta de 90 mm con ocular de goma y perilla de iluminación. */
  x2(g) {
    const r = prism(g, { L: 0.09, w: 0.044, h: 0.042, rFront: 0.017, rRear: 0.0155, below: 0.04, reticle: 'post_ticks' });
    put(g, cylX(0.007, 0.01, 14), MAT.body, -0.024, 0.006, -0.01);
    return r;
  },

  /** 2.5x: óptica de combate de 110 mm (tubo con campana y base integrada). Cerrada: se ve con la máscara. */
  x2_5(g) {
    return combatScope(g, { L: 0.11, r: 0.0155, bell: 0.019, below: 0.04 });
  },

  /** 3x: prisma largo de 120 mm, cuerpo de caja con objetivo redondo. */
  x3(g) {
    const below = 0.04;
    const L = 0.12;
    put(g, roundedBox(0.042, 0.04, L * 0.62, 0.008), MAT.body, 0, -0.002, -0.012);
    put(g, latheZ([[0.012, 0.016], [0.03, 0.0175], [L / 2, 0.0185], [L / 2 + 0.004, 0.0175]], 24), MAT.body);
    put(g, latheZ([[-L / 2 - 0.012, 0.0135], [-L / 2, 0.0145], [-L / 2 + 0.012, 0.0135]], 20), MAT.rubber);
    put(g, disc(0.016), MAT.lens, 0, 0, L / 2 + 0.002);
    put(g, roundedBox(0.012, 0.01, 0.02, 0.003), MAT.bodyDark, 0, 0.024, -0.01);
    put(g, roundedBox(0.03, below - 0.022, 0.06, 0.004), MAT.body, 0, -below + (below - 0.022) / 2 + 0.008, -0.01);
    railClamp(g, below, 0.07, { lever: 'screw', width: 0.03 });
    return { below, rear: L / 2 + 0.012, front: L / 2 + 0.004 };
  },

  /** 4x32 de combate (estilo ACOG): cuerpo de aluminio con aletas y la fibra óptica encima; ocular pequeño. */
  x4(g) {
    const below = 0.04;
    const L = 0.15;
    put(g, latheZ([[-L / 2, 0.0125], [-L / 2 + 0.016, 0.0145], [-0.02, 0.0175], [0.035, 0.0185], [L / 2 - 0.012, 0.021], [L / 2, 0.0205]], 26), MAT.body);
    // Aletas: dos costillas sobre el cuerpo que protegen la fibra
    for (const x of [-0.011, 0.011]) put(g, roundedBox(0.004, 0.012, 0.1, 0.0015), MAT.body, x, 0.019, 0.004);
    put(g, cylZ(0.0026, 0.086, 10), MAT.fiber, 0, 0.0205, 0.004);
    put(g, cylZ(0.0042, 0.012, 12), MAT.metal, 0, 0.0205, -0.042);
    // Ojo trasero pequeño (poca distancia de ojo) y tornillos de la montura a la izquierda
    put(g, latheZ([[-L / 2 - 0.006, 0.0115], [-L / 2, 0.0125]], 18), MAT.rubber);
    put(g, disc(0.0185), MAT.lensAmber, 0, 0, L / 2 + 0.0005);
    put(g, roundedBox(0.026, below - 0.018, 0.07, 0.004), MAT.body, 0, -below + (below - 0.018) / 2 + 0.007, 0);
    for (const z of [-0.018, 0.018]) put(g, cylX(0.005, 0.01, 12), MAT.metal, 0.019, -below + 0.006, z);
    railClamp(g, below, 0.075, { lever: 'screw', width: 0.028 });
    // Micro punto rojo encima (para el cuerpo a cuerpo, como las 4x de combate modernas)
    // (mira doble: con la rueda/Z se apunta por él; piggy = altura de su eje sobre el de la 4x y su vidrio)
    const piggy = microDot(g, 0.025, -0.012);
    return { below, rear: L / 2 + 0.006, front: L / 2, piggy };
  },

  /** Nocturna 3x: tubo grueso (~35 mm) con iluminador IR al lado, ocular de goma grande y lente de fósforo verde. */
  night(g) {
    const below = 0.042;
    const L = 0.17;
    put(g, latheZ([[-L / 2, 0.019], [-L / 2 + 0.03, 0.0195], [L / 2 - 0.03, 0.0195], [L / 2 - 0.02, 0.022], [L / 2, 0.022]], 26), MAT.bodyDark);
    put(g, latheZ([[-L / 2 - 0.03, 0.022], [-L / 2 - 0.012, 0.0215], [-L / 2, 0.019]], 24), MAT.rubber);
    put(g, disc(0.019), MAT.lensNv, 0, 0, L / 2 + 0.0005);
    // Iluminador IR a la derecha, con su soporte
    put(g, cylZ(0.0085, 0.07, 16), MAT.bodyDark, -0.03, 0.004, 0.035);
    put(g, roundedBox(0.012, 0.01, 0.03, 0.002), MAT.bodyDark, -0.021, 0.004, 0.035);
    put(g, disc(0.007), MAT.irLens, -0.03, 0.004, 0.0705);
    // Caja de pilas debajo y botonera
    put(g, roundedBox(0.03, 0.016, 0.07, 0.004), MAT.bodyDark, 0, -0.027, -0.01);
    put(g, roundedBox(0.008, 0.006, 0.012, 0.002), MAT.rubber, 0.02, 0.006, -0.03);
    railClamp(g, below, 0.075, { width: 0.03 });
    return { below, rear: L / 2 + 0.03, front: L / 2 };
  },

  /** Cazador 3-9x40: tubo de 30 mm, campana de 40 mm, torretas, anillo de aumentos estriado y anillos altos. */
  hunter(g) {
    const below = 0.046;
    const L = 0.32;
    put(g, latheZ([
      [-L / 2, 0.0195], [-L / 2 + 0.05, 0.0195], [-L / 2 + 0.075, 0.017], [-L / 2 + 0.085, 0.015],
      [L / 2 - 0.105, 0.015], [L / 2 - 0.06, 0.0235], [L / 2 - 0.01, 0.0245], [L / 2, 0.0242]
    ], 28), MAT.bodyDark);
    // Anillo de aumentos estriado junto al ocular
    for (let k = 0; k < 6; k++) put(g, latheZ([[0, 0.0203], [0.003, 0.0203]], 22), MAT.body, 0, 0, -L / 2 + 0.012 + k * 0.006);
    // Torretas: elevación arriba, deriva a la derecha, paralaje a la izquierda
    put(g, cylY(0.0105, 0.016, 18), MAT.body, 0, 0.023, -0.005);
    put(g, cylY(0.0098, 0.004, 18), MAT.metal, 0, 0.0325, -0.005);
    put(g, cylX(0.0105, 0.016, 18), MAT.body, -0.023, 0, -0.005);
    put(g, cylX(0.009, 0.012, 16), MAT.body, 0.021, 0, -0.005);
    put(g, roundedBox(0.03, 0.022, 0.034, 0.008), MAT.bodyDark, 0, 0, -0.005);
    // Anillos altos (dos) hasta el riel
    for (const z of [-0.07, 0.055]) {
      put(g, latheZ([[-0.009, 0.0182], [0.009, 0.0182]], 22), MAT.body, 0, 0, z);
      put(g, roundedBox(0.022, below - 0.016, 0.018, 0.003), MAT.body, 0, -below + (below - 0.016) / 2 + 0.002, z);
      put(g, roundedBox(0.03, 0.008, 0.022, 0.002), MAT.bodyDark, 0, -below + 0.004, z);
      put(g, cylX(0.0045, 0.01, 10), MAT.metal, 0.018, -below + 0.005, z);
    }
    put(g, disc(0.0225), MAT.lens, 0, 0, L / 2 + 0.0005);
    put(g, disc(0.0175), MAT.lens, 0, 0, -L / 2 - 0.0005).rotation.y = Math.PI;
    return { below, rear: L / 2, front: L / 2 };
  }
};

/** Prismática abierta (1.5x/2x): cuerpo de caja, objetivo redondo delante, ocular de goma detrás, vidrio con retícula. */
function prism(g, { L, w, h, rFront, rRear, below, reticle }) {
  // Cuerpo de caja HUECO a lo largo del eje (se mira a través): marco con un agujero redondo
  const hole = [];
  for (let k = 0; k < 20; k++) hole.push([Math.cos((k / 20) * Math.PI * 2) * rRear, Math.sin((k / 20) * Math.PI * 2) * rRear]);
  const hw = w / 2;
  const hh = h / 2;
  put(g, frame([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]], hole, L * 0.6), MAT.body, 0, 0, -L * 0.08);
  put(g, latheZ([[-L * 0.38, rRear], [L * 0.22, rRear]], 20), MAT.inner);
  put(g, latheZ([[L * 0.2, rFront + 0.003], [L / 2, rFront + 0.0035], [L / 2 + 0.003, rFront + 0.002]], 24), MAT.body);
  put(g, latheZ([[L * 0.2, rFront], [L / 2 + 0.004, rFront]], 22), MAT.inner);
  // Ocular de goma: lo único que se ve al apuntar (el resto del cuerpo se oculta; ver createOpticModel)
  put(g, latheZ([[-L / 2 - 0.012, rRear + 0.0035], [-L / 2, rRear + 0.004], [-L / 2 + 0.01, rRear + 0.003]], 22), MAT.rubberIn).userData.keepInAds = true;
  put(g, latheZ([[-L / 2 - 0.013, rRear], [-L / 2 + 0.012, rRear]], 20), MAT.inner);
  // Torreta tapada arriba e iluminación a un lado
  put(g, cylY(0.0065, 0.007, 14), MAT.bodyDark, 0, h / 2 + 0.003, -0.006);
  put(g, roundedBox(0.024, below - h / 2 - 0.006, L * 0.55, 0.003), MAT.body, 0, -below + (below - h / 2 - 0.006) / 2 + 0.006, -L * 0.06);
  railClamp(g, below, L * 0.6, { width: 0.028 });
  put(g, disc(rFront), MAT.glassGreen, 0, 0, L / 2 - 0.002).rotation.y = Math.PI;
  return { below, rear: L / 2 + 0.012, front: L / 2 + 0.003, glass: [rFront * 1.6, rFront * 1.6, 0, L / 2 - 0.004], reticle, round: rFront, open: true };
}

/** Óptica de combate cerrada (tubo con campana delantera y base integrada). */
function combatScope(g, { L, r, bell, below }) {
  put(g, latheZ([[-L / 2, r * 0.95], [-L / 2 + 0.02, r], [L / 2 - 0.035, r], [L / 2 - 0.015, bell], [L / 2, bell]], 26), MAT.body);
  put(g, latheZ([[-L / 2 - 0.01, r * 0.9], [-L / 2, r * 0.95]], 20), MAT.rubber);
  put(g, disc(bell - 0.002), MAT.lens, 0, 0, L / 2 + 0.0005);
  put(g, cylY(0.007, 0.008, 14), MAT.bodyDark, 0, r + 0.004, -0.006);
  put(g, roundedBox(0.026, below - r, L * 0.6, 0.004), MAT.body, 0, -below + (below - r) / 2 + 0.002, 0);
  railClamp(g, below, L * 0.62, { lever: 'screw', width: 0.028 });
  return { below, rear: L / 2 + 0.01, front: L / 2 };
}

/** Plantillas por mira (geometría compartida entre copias). */
const _templates = new Map();
/**
 * Piezas de cada copia montada (fuera de userData: Object3D.clone copia userData con JSON y no debe llevar mallas).
 * @type {WeakMap<THREE.Object3D, { glass: THREE.Mesh | null, glass2?: THREE.Mesh, adsHide: THREE.Mesh[] | null }>}
 */
const _extras = new WeakMap();

/** Vidrio de la retícula y piezas que se ocultan al apuntar de una mira montada. */
export function opticParts(obj) {
  return _extras.get(obj) || null;
}

function template(sightId, housing) {
  const key = housing === 'hunter' ? 'hunter' : sightId;
  let t = _templates.get(key);
  if (t) return t;
  const build = BUILDERS[key];
  if (!build) return null;
  const g = new THREE.Group();
  const info = build(g);
  g.userData.isOptic = true;
  g.userData.below = info.below;
  g.userData.rear = info.rear;
  g.userData.front = info.front;
  if (info.piggy) g.userData.piggyY = info.piggy.y;
  t = { group: g, info };
  _templates.set(key, t);
  return t;
}

/**
 * Modelo de una mira listo para montar (copia que comparte geometría). null si no hay modelo para ese id.
 * @param {{ id: string, housing: string, reticle: string, color: string }} sight spec de shared/sights.js
 */
export function createOpticModel(sight) {
  const t = template(sight.id, sight.housing);
  if (!t) return null;
  const g = t.group.clone(true);
  g.name = `optic_${sight.id}`;
  g.userData = { ...t.group.userData, sightId: sight.id };
  /** @type {{ glass: THREE.Mesh | null, glass2?: THREE.Mesh, adsHide: THREE.Mesh[] | null }} */
  const extras = { glass: null, adsHide: null };
  const gl = t.info.glass;
  if (gl) {
    // Vidrio con la retícula al infinito (material propio: sus uniformes dependen de dónde está montada)
    const glass = createReticleGlass(gl[0], gl[1], t.info.reticle || sight.reticle, sight.color, { eyeBox: t.info.eyeBox });
    glass.position.set(0, gl[2], gl[3]);
    glass.rotation.y = Math.PI;
    if (t.info.round) {
      glass.geometry.dispose();
      glass.geometry = new THREE.CircleGeometry(t.info.round, 24);
    }
    g.add(glass);
    extras.glass = glass;
  }
  if (t.info.piggy) {
    // Vidrio del micro punto rojo de encima (mira doble), con su punto rojo al infinito
    const pg = t.info.piggy.glass;
    const glass2 = createReticleGlass(pg[0], pg[1], 'dot', '#ff3b30');
    glass2.position.set(0, pg[2], pg[3]);
    glass2.rotation.y = Math.PI;
    g.add(glass2);
    extras.glass2 = glass2;
  }
  if (t.info.open) {
    // Óptica abierta: en una real, el aumento hace que la imagen llene el ocular (no se ve el túnel del cuerpo). Al
    // apuntar se ocultan el cuerpo y la base y queda el ocular de goma rodeando la imagen ampliada con su retícula.
    extras.adsHide = [];
    g.traverse((o) => {
      if (o.isMesh && !o.userData.keepInAds && !o.userData.isReticle) extras.adsHide.push(o);
    });
  }
  _extras.set(g, extras);
  return g;
}

/** Libera el material propio de la retícula de una copia (la geometría compartida no se toca). */
export function disposeOpticModel(obj) {
  const ex = obj ? _extras.get(obj) : null;
  for (const glass of [ex?.glass, ex?.glass2]) {
    if (!glass) continue;
    glass.material.dispose();
    glass.geometry.dispose();
  }
}

/** Ids con modelo propio (para pruebas y para el arnés de capturas). */
export const OPTIC_MODEL_IDS = Object.freeze(['red_dot', 'reflex', 'holo', 'x1_5', 'x2', 'x2_5', 'x3', 'x4', 'night', 'hunter_scope']);
