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
import { WATER_LEVEL, WORLD_HALF, createRNG, fbm2D, isScenarioMapId } from '/shared/mapData.js';
import { usesCheapMaterials } from '../core/textureBudget.js';
import { injectRealHillside, injectRealPanorama } from './realMaterials.js';
import { terrainPbrTextures } from './terrainPbr.js';
import { injectRealDesert } from './realScenarios.js';
import {
  IMPOSTOR_CELLS,
  getCocoraForestImpostorTexture,
  getCocoraHillsideTexture,
  getCocoraMistTexture,
  getCocoraPanoramaTexture
} from './cocoraVisuals.js';

/** Radio exterior del paisaje (m desde el centro del mapa): dentro del plano lejano de la cámara (1150 m). */
const OUTER_R = 1100;
/** En el valle, menos: desde un borde del mapa el lado opuesto también cabe en esos 1150 m (si no, se veía cortado). */
const VALLEY_OUTER_R = 850;
/** Divisiones: alrededor y hacia afuera. */
const DETAIL = Object.freeze({ SEGMENTS: 360, RINGS: 56 });
const DETAIL_PHONE = Object.freeze({ SEGMENTS: 240, RINGS: 30 });
const SECTORS = 12;
/** La niebla de este paisaje es esta fracción de la del mapa (deja ver las cordilleras a 1 km). */
const FAR_FOG = 0.78;
/** Nevado al fondo (dirección y tamaño): un volcán como los de la cordillera Central. */
const NEVADO = { x: 706, z: -353, radius: 200, height: 350 };

/** Radio y alto del anillo panorámico del valle: el paisaje de delante queda más bajo y las cumbres altas, detrás. */
const PANORAMA = Object.freeze({ bottomR: 705, topR: 680, height: 350, baseY: WATER_LEVEL - 20 });

const C_VALLEY = new THREE.Color('#5f9440');
const C_FOREST = new THREE.Color('#3b7238');
const C_HIGH = new THREE.Color('#4f7546');
const C_ROCK = new THREE.Color('#8d877d');
const C_MOSS_ROCK = new THREE.Color('#78805c');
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
  // Lomas medianas delante del anillo panorámico; la cordillera alta y el nevado asoman por detrás de él
  h += smooth((dist - 120) / 260) * (22 + 58 * ridge);
  const behind = smooth((Math.hypot(x, z) - PANORAMA.bottomR - 5) / 60);
  if (behind === 0) return h;
  h += behind * (50 + 190 * ridge);
  // Nevado: un cono amplio con la cima redondeada
  const dn = Math.hypot(x - NEVADO.x, z - NEVADO.z) / NEVADO.radius;
  if (dn < 1) h += behind * Math.pow(1 - dn, 1.7) * NEVADO.height;
  // El borde exterior sube siempre (no queda un corte contra el cielo)
  h += behind * smooth((outerT - 0.86) / 0.14) * 130;
  return h;
}

function valleyColor(h, slope, out) {
  const rel = h - WATER_LEVEL;
  if (rel > 430) return out.copy(C_SNOW).lerp(C_ROCK, smooth((slope - 1.4) / 0.8) * 0.6);
  if (rel > 260) out.copy(C_ROCK).lerp(C_HIGH, smooth((330 - rel) / 70) * 0.5);
  else if (rel > 150) out.copy(C_HIGH).lerp(C_ROCK, smooth((rel - 150) / 150));
  else if (rel > 45) out.copy(C_FOREST).lerp(C_HIGH, smooth((rel - 45) / 105));
  else out.copy(C_VALLEY).lerp(C_FOREST, smooth(rel / 45));
  // Escarpes de roca gris-musgosa en las laderas exteriores empinadas (como en la imagen de referencia)
  if (slope > 0.42 && rel <= 260) {
    out.lerp(slope > 0.78 ? C_ROCK : C_MOSS_ROCK, smooth((slope - 0.42) / 0.55) * 0.78);
  }
  return out;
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
  valley: { height: valleyHeight, color: valleyColor, textured: true, outerR: VALLEY_OUTER_R },
  desert: { height: desertHeight, color: desertColor },
  // Altamar: nada más que el mar (seaPlane.js) hasta el horizonte
  ocean: null
});

/** Normales y colores por vértice de las laderas del valle (la rejilla entera, también en las uniones de sectores). */
function smoothHillside(pos, heights, cols, index, profile) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const normals = /** @type {Float32Array} */ (g.attributes.normal.array);
  // La primera y la última columna son el mismo ángulo: misma normal (sin costura)
  for (let a = 0; a < normals.length; a += cols * 3) {
    const b = a + (cols - 1) * 3;
    for (let k = 0; k < 3; k++) normals[a + k] = normals[b + k] = (normals[a + k] + normals[b + k]) / 2;
  }
  const colors = new Float32Array(pos.length);
  const c = new THREE.Color();
  for (let i = 0; i < heights.length; i++) {
    const ny = Math.max(0.05, normals[i * 3 + 1]);
    profile.color(heights[i], Math.sqrt(Math.max(0, 1 - ny * ny)) / ny, c).toArray(colors, i * 3);
  }
  g.dispose();
  return { normals, colors };
}

/** Dosel de bosque y roca estratificada sobre el color de la ladera, en coordenadas de mundo. */
function injectHillside(shader, texture) {
  shader.uniforms.tHillside = { value: texture };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vHillPos;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHillPos = position;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform sampler2D tHillside;\nvarying vec3 vHillPos;')
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
  {
    float canopy = texture2D(tHillside, vHillPos.xz * 0.0125).r * 0.65 + texture2D(tHillside, vHillPos.zx * 0.0041).r * 0.35;
    float strata = texture2D(tHillside, vec2((vHillPos.x + vHillPos.z) * 0.006, vHillPos.y * 0.016)).g;
    float rocky = 1.0 - smoothstep(0.02, 0.10, vColor.g - vColor.r);
    diffuseColor.rgb *= mix(0.38 + canopy * 1.45, 0.45 + strata * 1.15, rocky);
  }`
    );
}

export const horizonLandscapeMethods = {
  /** Libera geometrías y materiales propios del paisaje exterior sin destruir las texturas compartidas en caché. */
  disposeHorizonLandscape() {
    for (const key of ['horizonLandscape', 'horizonBackdrop']) {
      const grp = this[key];
      if (!grp) continue;
      grp.removeFromParent();
      const mats = new Set();
      grp.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m && mats.add(m));
          else mats.add(o.material);
        }
      });
      for (const m of mats) m.dispose();
      this[key] = null;
    }
  },

  /** Arma (o rehace) el paisaje de fondo para el mapa actual. */
  buildHorizonLandscape(map) {
    this.disposeHorizonLandscape();
    const profile = map.biome in PROFILES ? PROFILES[map.biome] : PROFILES.valley;
    if (!profile) return;
    const outerR = profile.outerR ?? OUTER_R;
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
        const r = rEdge + (outerR - rEdge) * Math.pow(t, 1.55);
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
    const sectors = Array.from({ length: SECTORS }, () => ({ fp: new Float32Array(perSector * 9), fc: new Float32Array(perSector * 9), fn: new Float32Array(perSector * 9), n: 0 }));
    // Valle: laderas suaves (normal y color por vértice) con textura; el desierto sigue con caras planas
    const soft = profile.textured ? smoothHillside(pos, heights, cols, index, profile) : null;
    // El desierto lleva además la normal suave, que solo leen los materiales realistas (realScenarios.js)
    const hills = map.biome === 'desert' && terrainPbrTextures() ? smoothHillside(pos, heights, cols, index, profile).normals : null;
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
      if (soft) {
        [ia, ib, ic].forEach((v, k) => {
          s.fn.set(soft.normals.subarray(v * 3, v * 3 + 3), at + k * 3);
          s.fc.set(soft.colors.subarray(v * 3, v * 3 + 3), at + k * 3);
        });
        continue;
      }
      const hMax = Math.max(va.y, vb.y, vc.y);
      const run = Math.max(1, Math.hypot(vb.x - va.x, vb.z - va.z), Math.hypot(vc.x - va.x, vc.z - va.z));
      const slope = (hMax - Math.min(va.y, vb.y, vc.y)) / run;
      if (hills) [ia, ib, ic].forEach((v, k) => s.fn.set(hills.subarray(v * 3, v * 3 + 3), at + k * 3));
      profile.color((heights[ia] + heights[ib] + heights[ic]) / 3, slope, col);
      // Un poco de variación por cara (manchas de bosque y potrero)
      const v = 0.97 + ((t * 2654435761) % 1000) / 1000 * 0.06;
      for (let k = 0; k < 3; k++) s.fc.set([col.r * v, col.g * v, col.b * v], at + k * 3);
    }

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: !soft });
    const hillside = soft ? getCocoraHillsideTexture() : null;
    // Niebla más suave que la del mapa (misma densidad y color de la escena, multiplicada por FAR_FOG)
    mat.onBeforeCompile = (shader) => {
      if (hillside) {
        injectHillside(shader, hillside);
        injectRealHillside(shader);
      } else if (hills) injectRealDesert(shader);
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
    mat.customProgramCacheKey = () => (hillside ? 'horizon-hillside' : hills ? 'horizon-desert' : 'horizon-flat');
    const ring = new THREE.Group();
    ring.name = 'horizonLandscape';
    for (const { fp, fc, fn } of sectors) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(fc, 3));
      if (soft) geo.setAttribute('normal', new THREE.BufferAttribute(fn, 3));
      else geo.computeVertexNormals();
      if (hills) geo.setAttribute('aHillNormal', new THREE.BufferAttribute(fn, 3));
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

    // Límite exterior del Valle del Cocora con 0 árboles 3D pesados (grupo hermano horizonBackdrop para mantener intactos
    // los 12 sectores de terreno en horizonLandscape.children):
    // 1) Anillo cilíndrico panorámico 360° (CanvasTexture pintada con bosque andino, palmas de cera y bruma verde-azulada)
    // 2) Tarjetas impostor ligeras (2 triángulos c/u, alphaTest: 0.5) sobre las laderas exteriores elevadas (335..515 m)
    const isCocoraValley = (!map.biome || map.biome === 'valley') && !isScenarioMapId(map.mapId);
    if (isCocoraValley && this.foliageGroup) {
      const backdrop = new THREE.Group();
      backdrop.name = 'horizonBackdrop';
      const applySoftFarFog = (material, factor = 0.62) => {
        material.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <fog_fragment>',
            `#ifdef USE_FOG
  float farFogDepth = vFogDepth * ${factor.toFixed(3)};
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * farFogDepth * farFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, farFogDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`
          );
        };
      };

      // Anillo panorámico exterior (128 triángulos en total, 1 draw call)
      const panoTex = getCocoraPanoramaTexture();
      const panoGeo = new THREE.CylinderGeometry(PANORAMA.topR, PANORAMA.bottomR, PANORAMA.height, 64, 1, true);
      const panoUv = panoGeo.attributes.uv;
      const panoN = panoGeo.attributes.normal;
      for (let i = 0; i < panoUv.count; i++) {
        panoUv.setX(i, panoUv.getX(i) * 3);
        panoN.setXYZ(i, 0, -1, 0); // se ve por dentro (BackSide la invierte): luz pareja en los 360°
      }
      panoGeo.translate(0, PANORAMA.baseY + PANORAMA.height / 2, 0);
      const panoMat = new THREE.MeshLambertMaterial({
        map: panoTex,
        alphaTest: 0.45,
        side: THREE.BackSide,
        fog: true
      });
      applySoftFarFog(panoMat, 0.56);
      const panoFog = panoMat.onBeforeCompile;
      panoMat.onBeforeCompile = (shader, r) => {
        panoFog.call(panoMat, shader, r);
        injectRealPanorama(shader);
      };
      panoMat.customProgramCacheKey = () => 'cocora-panorama';
      const panoMesh = new THREE.Mesh(panoGeo, panoMat);
      panoMesh.name = 'cocoraPanoramaRing';
      panoMesh.castShadow = false;
      panoMesh.receiveShadow = false;
      panoMesh.matrixAutoUpdate = false;
      panoMesh.updateMatrix();
      backdrop.add(panoMesh);

      // Impostors exteriores (billboards orientados al valle, ~900 triángulos en 4 llamadas de dibujo)
      const impTex = getCocoraForestImpostorTexture();
      const impMat = new THREE.MeshLambertMaterial({
        map: impTex,
        alphaTest: 0.5,
        alphaToCoverage: true,
        side: THREE.DoubleSide,
        fog: true
      });
      applySoftFarFog(impMat, 0.82);

      const makeCellQuad = ([u0, v0, u1, v1]) => {
        const g = new THREE.PlaneGeometry(1, 1);
        g.translate(0, 0.48, 0);
        for (let i = 0; i < 4; i++) g.attributes.normal.setXYZ(i, 0, 1, 0); // misma luz que el suelo, a cualquier lado
        const uv = g.attributes.uv;
        // PlaneGeometry UV orden: (0,1), (1,1), (0,0), (1,0)
        uv.setXY(0, u0, v1);
        uv.setXY(1, u1, v1);
        uv.setXY(2, u0, v0);
        uv.setXY(3, u1, v0);
        g.computeBoundingSphere();
        return g;
      };
      const rng = createRNG((seed ^ 0x5f3759df) >>> 0);
      const totalCards = usesCheapMaterials() ? 150 : 460;
      /** Matrices por celda del atlas: 2 de palmas y 2 de bosque. */
      const cards = { palms: [[], []], forest: [[], []] };
      const dummy = new THREE.Object3D();

      for (let i = 0; i < totalCards; i++) {
        const ang = (i / totalCards) * Math.PI * 2 + (rng() - 0.5) * 0.045;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rEdge = edgeHalf / Math.max(Math.abs(ca), Math.abs(sa));
        const distOut = 14 + Math.pow(rng(), 0.88) * 235;
        const r = rEdge + distOut;
        if (r > PANORAMA.topR - 12) continue;
        const x = ca * r;
        const z = sa * r;
        // Dejar libre la garganta norte y la desembocadura sur del río para preservar la vista abierta del cauce
        if (Math.abs(x) < 42 && (z < -edgeHalf + 10 || z > edgeHalf - 10)) continue;
        const ex = Math.max(-edgeHalf + 0.5, Math.min(edgeHalf - 0.5, ca * rEdge));
        const ez = Math.max(-edgeHalf + 0.5, Math.min(edgeHalf - 0.5, sa * rEdge));
        const edgeH = map.getTerrainHeightAt(ex, ez) - 0.35;
        const outerT = Math.pow((r - rEdge) / (outerR - rEdge), 1 / 1.55);
        const y = profile.height(x, z, distOut, edgeH, outerT, seed) - 1.2;
        const isPalm = i % 5 < 1;
        const w = isPalm ? 13 + rng() * 5 : 26 + rng() * 16;
        const h = isPalm ? w * 2 : w * 0.5;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, Math.atan2(-x, -z) + (rng() - 0.5) * 0.25, 0);
        dummy.scale.set(w, h, 1);
        dummy.updateMatrix();
        cards[isPalm ? 'palms' : 'forest'][(i >> 1) % 2].push(dummy.matrix.clone());
      }

      for (const [kind, label] of [['palms', 'cocoraOuterPalmImpostors'], ['forest', 'cocoraOuterForestImpostors']]) for (const v of [0, 1]) {
        const list = cards[kind][v];
        if (!list.length) continue;
        const quadGeo = makeCellQuad(IMPOSTOR_CELLS[kind][v]);
        const inst = new THREE.InstancedMesh(quadGeo, impMat, list.length);
        inst.name = label;
        for (let i = 0; i < list.length; i++) inst.setMatrixAt(i, list[i]);
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.castShadow = false;
        inst.receiveShadow = false;
        inst.matrixAutoUpdate = false;
        backdrop.add(inst);
      }
      // 3) Bancos de niebla sobre las faldas: planos blandos que miran al valle (1 llamada de dibujo). La niebla general del
      //    valle es más suave (sky.js) y la bruma queda aquí
      const mistMat = new THREE.MeshLambertMaterial({ map: getCocoraMistTexture(), transparent: true, opacity: 0.6, depthWrite: false, fog: true });
      applySoftFarFog(mistMat, 0.6);
      const banks = usesCheapMaterials() ? 10 : 22;
      const mistGeo = new THREE.PlaneGeometry(1, 1);
      for (let i = 0; i < 4; i++) mistGeo.attributes.normal.setXYZ(i, 0, 1, 0);
      const mist = new THREE.InstancedMesh(mistGeo, mistMat, banks);
      mist.name = 'cocoraSlopeMist';
      for (let i = 0; i < banks; i++) {
        const ang = ((i + rng() * 0.7) / banks) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rEdge = edgeHalf / Math.max(Math.abs(ca), Math.abs(sa));
        const distOut = 60 + rng() * (PANORAMA.topR - rEdge - 110);
        const r = rEdge + distOut;
        const edgeH = map.getTerrainHeightAt(Math.max(-edgeHalf + 0.5, Math.min(edgeHalf - 0.5, ca * rEdge)), Math.max(-edgeHalf + 0.5, Math.min(edgeHalf - 0.5, sa * rEdge)));
        const w = 120 + rng() * 120;
        const h = w * (0.24 + rng() * 0.1);
        dummy.position.set(ca * r, profile.height(ca * r, sa * r, distOut, edgeH, 0, seed) + h * 0.3 + 4, sa * r);
        dummy.rotation.set(0, Math.atan2(-ca, -sa), 0);
        dummy.scale.set(w, h, 1);
        dummy.updateMatrix();
        mist.setMatrixAt(i, dummy.matrix);
      }
      mist.computeBoundingSphere();
      mist.renderOrder = 2;
      mist.matrixAutoUpdate = false;
      backdrop.add(mist);
      backdrop.matrixAutoUpdate = false;
      this.foliageGroup.add(backdrop);
      this.horizonBackdrop = backdrop;
    }
  }
};
