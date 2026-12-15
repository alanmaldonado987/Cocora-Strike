// client/js/world/horizonLandscape.js
// Paisaje de fondo más allá de los límites del mapa: un anillo de terreno que arranca pegado al borde del suelo que se
// dibuja (todo el valle, o map.groundHalf en un escenario), a la altura del terreno del mapa. El bioma del mapa elige el
// perfil: en el valle baja a colinas y valles, sube a cordilleras cada vez más altas y, al fondo, un nevado; en el
// desierto (map.biome = 'desert'), un llano corto de arena y enseguida cerros y mesetas de roca rojiza. Da profundidad
// al horizonte en vez de terminar en el borde del mapa y el cielo.
// - Es solo decorado: no tiene colisión ni lo toca la física (no se puede llegar: el área de juego termina antes).
// - Un material y SECTORS trozos alrededor: solo se dibujan los que caen en cámara (antes el anillo entero, 120 000 vértices
//   por fotograma, también lo de detrás). En los teléfonos, con la mitad de divisiones hacia afuera. Colores por vértice (valle, bosque, roca y nieve) y sombreado plano low-poly.
// - Su niebla es más suave que la del mapa (FAR_FOG): sigue el color de la niebla del juego (día, noche, tormenta)
//   pero deja ver las siluetas lejanas, como la bruma real de los Andes.
// Mixin de VoxelWorld (usa `this` como el mundo).

import * as THREE from 'three';
import { WATER_LEVEL, WORLD_HALF, fbm2D } from '/shared/mapData.js';
import { usesCheapMaterials } from '../core/textureBudget.js';

/** Radio exterior del paisaje (m desde el centro del mapa): dentro del plano lejano de la cámara (1150 m). */
const OUTER_R = 1100;
/** Divisiones: alrededor y hacia afuera. */
const DETAIL = Object.freeze({ SEGMENTS: 360, RINGS: 56 });
const DETAIL_PHONE = Object.freeze({ SEGMENTS: 240, RINGS: 30 });
const SECTORS = 12;
/** La niebla de este paisaje es esta fracción de la del mapa (deja ver las cordilleras a 1 km). */
const FAR_FOG = 0.78;
/** Nevado al fondo (dirección y tamaño): un volcán como los de la cordillera Central. */
const NEVADO = { x: 960, z: -480, radius: 330, height: 560 };

const C_VALLEY = new THREE.Color('#5f8d3d');
const C_FOREST = new THREE.Color('#355f2c');
const C_HIGH = new THREE.Color('#4b5b3b');
const C_ROCK = new THREE.Color('#77746a');
const C_SNOW = new THREE.Color('#eef3f6');

const smooth = (t) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

/** Valle: altura del paisaje en (x, z) a `dist` m por fuera del borde, partiendo de la altura del borde `edgeH`. */
function valleyHeight(x, z, dist, edgeH, outerT, seed) {
  // Colinas y valles suaves cerca del mapa
  const hills = WATER_LEVEL + 10 + fbm2D(x * 0.0045, z * 0.0045, seed + 11, 4) * 34;
  let h = edgeH + (hills - edgeH) * smooth(dist / 140);
  // Cordilleras cada vez más altas hacia afuera (ruido de crestas)
  const ridgeN = fbm2D(x * 0.0026 + 40, z * 0.0026 - 17, seed + 23, 5);
  const ridge = Math.pow(1 - Math.abs(ridgeN * 2 - 1), 2.2);
  // Primero lomas medianas (a 250-500 m) y la cordillera alta al fondo (desde ~550 m)
  h += smooth((dist - 120) / 260) * (25 + 70 * ridge);
  h += smooth((dist - 520) / 260) * (60 + 240 * ridge);
  // Nevado: un cono amplio con la cima redondeada
  const dn = Math.hypot(x - NEVADO.x, z - NEVADO.z) / NEVADO.radius;
  if (dn < 1) h += Math.pow(1 - dn, 1.7) * NEVADO.height;
  // El borde exterior sube siempre (no queda un corte contra el cielo)
  h += smooth((outerT - 0.86) / 0.14) * 180;
  return h;
}

function valleyColor(h, slope, out) {
  const rel = h - WATER_LEVEL;
  if (rel > 430) return out.copy(C_SNOW).lerp(C_ROCK, smooth((slope - 1.4) / 0.8) * 0.6);
  if (rel > 260) return out.copy(C_ROCK).lerp(C_HIGH, smooth((330 - rel) / 70) * 0.5);
  if (rel > 150) return out.copy(C_HIGH).lerp(C_ROCK, smooth((rel - 150) / 150));
  if (rel > 45) return out.copy(C_FOREST).lerp(C_HIGH, smooth((rel - 45) / 105));
  return out.copy(C_VALLEY).lerp(C_FOREST, smooth(rel / 45));
}

const D_SAND = new THREE.Color('#d8b98a');
const D_OCHRE = new THREE.Color('#c48f5c');
const D_RUST = new THREE.Color('#9a5d3c');
const D_ROCK = new THREE.Color('#7b6556');
const D_DUST = new THREE.Color('#bfa58a');

/**
 * Desierto: un llano de arena de unos 20 m y enseguida cerros (a 60-150 m del borde ya pasan de 40 m), mesetas de
 * cima plana más atrás y el borde exterior siempre arriba.
 */
function desertHeight(x, z, dist, edgeH, outerT, seed) {
  const dunes = fbm2D(x * 0.02, z * 0.02, seed + 5, 3) * 2.5;
  let h = edgeH + dunes * smooth(dist / 30);
  const ridgeN = fbm2D(x * 0.004 + 11, z * 0.004 - 29, seed + 41, 5);
  const ridge = Math.pow(1 - Math.abs(ridgeN * 2 - 1), 1.8);
  h += smooth((dist - 18) / 110) * (38 + 70 * ridge);
  // Mesetas: el ruido alto se recorta en escalones de cima plana
  const mesaN = fbm2D(x * 0.0021 - 7, z * 0.0021 + 3, seed + 59, 4);
  const mesa = Math.min(1, Math.floor(Math.max(0, mesaN - 0.35) * 9) / 3);
  h += smooth((dist - 220) / 260) * (60 + 160 * mesa + 90 * ridge);
  h += smooth((outerT - 0.86) / 0.14) * 160;
  return h;
}

function desertColor(h, slope, out) {
  const rel = h - WATER_LEVEL;
  // Por altura: arena al pie, ocre en las laderas, roca arriba; la pendiente oscurece hacia óxido poco a poco (sin
  // cortes: un corte duro deja un serrucho de triángulos al pie de los cerros)
  out.copy(D_SAND).lerp(D_OCHRE, smooth((rel - 10) / 45));
  out.lerp(D_ROCK, smooth((rel - 120) / 160) * 0.7);
  out.lerp(D_RUST, smooth((slope - 0.6) / 1.2) * 0.55 * smooth((rel - 12) / 30));
  return out.lerp(D_DUST, smooth((rel - 260) / 200) * 0.4);
}

/** Perfil del paisaje según el bioma del mapa. */
const PROFILES = Object.freeze({
  valley: { height: valleyHeight, color: valleyColor },
  desert: { height: desertHeight, color: desertColor },
  // Altamar: nada más que el mar (seaPlane.js) hasta el horizonte
  ocean: null
});

export const horizonLandscapeMethods = {
  /** Arma (o rehace) el paisaje de fondo para el mapa actual. */
  buildHorizonLandscape(map) {
    if (this.horizonLandscape) {
      this.horizonLandscape.removeFromParent();
      for (const m of this.horizonLandscape.children) m.geometry.dispose();
    }
    this.horizonLandscape = null;
    const profile = map.biome in PROFILES ? PROFILES[map.biome] : PROFILES.valley;
    if (!profile) return;
    const { SEGMENTS, RINGS } = usesCheapMaterials() ? DETAIL_PHONE : DETAIL;
    // Desde el borde del suelo que se dibuja: todo el valle o el llano de un escenario (terrain.js, map.groundHalf)
    const edgeHalf = map.groundHalf ?? WORLD_HALF;
    const seed = (map.seed ?? 1) >>> 0;
    const cols = SEGMENTS + 1;
    const pos = new Float32Array(cols * (RINGS + 1) * 3);
    const heights = new Float32Array(cols * (RINGS + 1));
    for (let j = 0; j <= RINGS; j++) {
      const t = j / RINGS;
      for (let i = 0; i <= SEGMENTS; i++) {
        const a = (i / SEGMENTS) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        // Borde del mapa (cuadrado) en esta dirección y altura del terreno ahí (un poco más abajo: sin parpadeo)
        const rEdge = edgeHalf / Math.max(Math.abs(ca), Math.abs(sa));
        const r = rEdge + (OUTER_R - rEdge) * Math.pow(t, 1.55);
        const x = ca * r;
        const z = sa * r;
        const ex = Math.max(-edgeHalf + 0.5, Math.min(edgeHalf - 0.5, ca * rEdge));
        const ez = Math.max(-edgeHalf + 0.5, Math.min(edgeHalf - 0.5, sa * rEdge));
        const edgeH = map.getTerrainHeightAt(ex, ez) - 0.35;
        const h = j === 0 ? edgeH : profile.height(x, z, r - rEdge, edgeH, t, seed);
        const k = j * cols + i;
        pos[k * 3] = x;
        pos[k * 3 + 1] = h;
        pos[k * 3 + 2] = z;
        heights[k] = h;
      }
    }
    const index = [];
    for (let j = 0; j < RINGS; j++) {
      for (let i = 0; i < SEGMENTS; i++) {
        const a = j * cols + i;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        // Caras hacia arriba (el ángulo crece de +X hacia +Z)
        index.push(a, b, c, b, d, c);
      }
    }
    // Sombreado plano (low-poly como el resto del valle): cada triángulo con sus vértices y un color por cara
    const tris = index.length / 3;
    const perSector = tris / SECTORS;
    const sectors = Array.from({ length: SECTORS }, () => ({ fp: new Float32Array(perSector * 9), fc: new Float32Array(perSector * 9), n: 0 }));
    const col = new THREE.Color();
    const va = new THREE.Vector3();
    const vb = new THREE.Vector3();
    const vc = new THREE.Vector3();
    for (let t = 0; t < tris; t++) {
      const ia = index[t * 3];
      const ib = index[t * 3 + 1];
      const ic = index[t * 3 + 2];
      va.fromArray(pos, ia * 3);
      vb.fromArray(pos, ib * 3);
      vc.fromArray(pos, ic * 3);
      const s = sectors[Math.floor(((t >> 1) % SEGMENTS) / (SEGMENTS / SECTORS))]; // dos triángulos por casilla
      const at = s.n++ * 9;
      s.fp.set([va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z], at);
      const hMax = Math.max(va.y, vb.y, vc.y);
      const run = Math.max(1, Math.hypot(vb.x - va.x, vb.z - va.z), Math.hypot(vc.x - va.x, vc.z - va.z));
      const slope = (hMax - Math.min(va.y, vb.y, vc.y)) / run;
      profile.color((heights[ia] + heights[ib] + heights[ic]) / 3, slope, col);
      // Un poco de variación por cara (manchas de bosque y potrero)
      const v = 0.97 + ((t * 2654435761) % 1000) / 1000 * 0.06;
      for (let k = 0; k < 3; k++) s.fc.set([col.r * v, col.g * v, col.b * v], at + k * 3);
    }

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    // Niebla más suave que la del mapa (misma densidad y color de la escena, multiplicada por FAR_FOG)
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
  float farFogDepth = vFogDepth * ${FAR_FOG.toFixed(3)};
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * farFogDepth * farFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, farFogDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`
      );
    };
    const ring = new THREE.Group();
    ring.name = 'horizonLandscape';
    for (const { fp, fc } of sectors) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(fc, 3));
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'horizonLandscape';
      mesh.receiveShadow = false;
      mesh.castShadow = false;
      mesh.matrixAutoUpdate = false;
      ring.add(mesh);
    }
    ring.matrixAutoUpdate = false;
    this.scene.add(ring);
    this.horizonLandscape = ring;
  }
};
