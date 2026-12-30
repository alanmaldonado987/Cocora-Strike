// client/js/world/materials.js
// Materiales del mundo: toon cel-shaded con contorno, follaje con viento en GPU, deformación orgánica de geometrías
// y la caché de materiales/geometrías compartidas (sharedMaterials/sharedGeometries) que disposeObjectTree respeta.

import * as THREE from 'three';
import { MODEL_TEX } from '../models/cocoraModels.js';
import { getSharedToonGradient } from '../player/avatar.js';
import { usesCheapMaterials } from '../core/textureBudget.js';
import { applyRockRealism, injectGrassRoots, injectSoftFoliageLight } from './realMaterials.js';
import {
  getCocoraMossyStoneWallPbr,
  getCocoraMossyWoodPbr
} from './cocoraVisuals.js';
import { createAllInstancedPrototypes } from './foliage.js';
import { GroundCover, getGroundCoverTextures } from './groundCover.js';
import { GrassBlades, createBladeUniforms, grassBladesRadius } from './grassBlades.js';
import { detectMobile } from '../core/autoQuality.js';
import {
  createRiverBumpRoughTexture,
  createOpenWaterTexture,
  createRiverFlowTexture,
  createRiverNormalTexture,
  createFoamShaderMaterial
} from './water.js';

export function createCelToonMaterial(options = {}, rimStrength = 0.58) {
  const mat = new THREE.MeshToonMaterial({
    gradientMap: getSharedToonGradient(),
    ...options
  });
  if (rimStrength > 0) {
    // Marca para la consolidación de materiales (materialConsolidation.js): mismo contorno, mismo shader
    mat.userData.celRim = rimStrength;
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        #ifdef FLAT_SHADED
          vec3 celNorm = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        #else
          vec3 celNorm = normalize(vNormal);
        #endif
        float celRim = 1.0 - abs(dot(celNorm, normalize(vViewPosition)));
        outgoingLight *= mix(1.0, ${Number((1 - rimStrength).toFixed(2))}, smoothstep(0.76, 0.96, celRim));
        #include <opaque_fragment>
        `
      );
    };
  }
  return mat;
}

export function perturbGeometry(geo, amount = 0.14, seedOffset = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const h = Math.sin(vx * 12.7 + vy * 7.3 + vz * 15.1 + seedOffset) * 43758.5453;
    const n = (h - Math.floor(h)) * 2 - 1;
    const scale = 1 + n * amount;
    pos.setXYZ(i, vx * scale, vy * scale, vz * scale);
  }
  g.computeVertexNormals();
  return g;
}

export function mergeOrganicParts(parts) {
  const positions = [];
  const normals = [];
  const colors = [];
  const uvs = [];
  const partColors = [];
  const tmpColor = new THREE.Color();
  const mat4 = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const posVec = new THREE.Vector3();
  const scaleVec = new THREE.Vector3();
  const normMat = new THREE.Matrix3();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  let minY = Infinity;
  let maxY = -Infinity;
  let maxR = 0.01;

  for (const p of parts) {
    const baseGeo = p.geo;
    if (!baseGeo.attributes.normal) baseGeo.computeVertexNormals();
    const nonIdx = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo;

    posVec.set(p.x || 0, p.y || 0, p.z || 0);
    euler.set(p.rx || 0, p.ry || 0, p.rz || 0);
    quat.setFromEuler(euler);
    scaleVec.set(p.sx || 1, p.sy || 1, p.sz || 1);
    mat4.compose(posVec, quat, scaleVec);
    normMat.getNormalMatrix(mat4);

    tmpColor.set(p.color || '#2b9348');
    const pAttr = nonIdx.attributes.position;
    const nAttr = nonIdx.attributes.normal;

    for (let i = 0; i < pAttr.count; i++) {
      v.fromBufferAttribute(pAttr, i).applyMatrix4(mat4);
      positions.push(v.x, v.y, v.z);
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
      const r = Math.hypot(v.x, v.z);
      if (r > maxR) maxR = r;

      n.fromBufferAttribute(nAttr, i).applyMatrix3(normMat).normalize();
      normals.push(n.x, n.y, n.z);

      const ax = Math.abs(n.x);
      const ay = Math.abs(n.y);
      const az = Math.abs(n.z);
      if (ay >= ax && ay >= az) uvs.push(v.x * 0.52, v.z * 0.52);
      else if (ax >= az) uvs.push(v.z * 0.52, v.y * 0.52);
      else uvs.push(v.x * 0.52, v.y * 0.52);

      partColors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }

    if (nonIdx !== baseGeo) nonIdx.dispose();
    baseGeo.dispose();
  }

  // Gradiente vertical y radial de luz ("chunky stylized"): oclusión suave en la base e iluminación cálida en la copa
  const spanY = Math.max(0.25, maxY - minY);
  const vCount = positions.length / 3;
  for (let i = 0; i < vCount; i++) {
    const px = positions[i * 3];
    const py = positions[i * 3 + 1];
    const pz = positions[i * 3 + 2];
    const ny = normals[i * 3 + 1];
    const hT = Math.max(0, Math.min(1, (py - minY) / spanY));
    const rT = Math.min(1, Math.hypot(px, pz) / maxR);
    const shade = 0.72 + hT * 0.34 + Math.max(0, ny) * 0.08 + rT * 0.05;
    colors.push(
      Math.min(1, partColors[i * 3] * shade),
      Math.min(1, partColors[i * 3 + 1] * shade),
      Math.min(1, partColors[i * 3 + 2] * shade)
    );
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

// rimOutline: oscurece las superficies vistas de canto (contorno cel-shaded). Las flores lo
// desactivan para que los pétalos conserven su color vivo.
function createWindFoliageMaterial(
  windUniform,
  swayAmp = 0.035,
  side = THREE.FrontSide,
  rimOutline = true,
  map = null,
  hasVertexColors = !map,
  hole = null,
  leafAmp = 0
) {
  const mat = new THREE.MeshToonMaterial({
    vertexColors: hasVertexColors,
    map,
    gradientMap: getSharedToonGradient(),
    side
  });
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
  }
  // leafAmp > 0: viento por vértice (treeSway.js, atributo aSway): el tronco quieto o cediendo desde la base y las hojas
  // temblando cada una con su fase, hasta leafAmp metros. Es otro programa (la geometría tiene que traer aSway)
  const perVertex = leafAmp > 0;
  // El caché de shaders de three usa el texto de onBeforeCompile: distinguir la variante sin contorno
  // hole ({ uViewer, uHole }): las instancias a menos de uHole metros del jugador no se dibujan (ahí van las hojas
  // sueltas de la prueba ?pasto=hojas, grassBlades.js). Es otro programa: solo se crea en esa prueba.
  mat.customProgramCacheKey = () => (rimOutline ? 'wind-foliage-rim' : 'wind-foliage-flat') + (hole ? '-hole' : '') + (perVertex ? '-sway' : '');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uSwayAmp = { value: swayAmp };
    injectSoftFoliageLight(shader);
    if (perVertex) shader.uniforms.uLeafAmp = { value: leafAmp };
    if (hole) {
      shader.uniforms.uHoleViewer = hole.uViewer;
      shader.uniforms.uHoleRadius = hole.uHole;
    }
    shader.vertexShader =
      `uniform float uWindTime;\nuniform float uSwayAmp;\n${perVertex ? 'uniform float uLeafAmp;\nattribute vec2 aSway;\n' : ''}${hole ? 'uniform vec3 uHoleViewer;\nuniform float uHoleRadius;\n' : ''}` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float hMask = max(0.0, transformed.y - 0.35);
        #ifdef USE_INSTANCING
          vec3 instWorld = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          vec3 instWorld = vec3(0.0);
        #endif
        ${perVertex
          ? `// Racha: el árbol cede desde donde diga aSway.y (la base, quieta). Hojas: cada una tiembla con su fase
        float windPhase = uWindTime * 2.0 + instWorld.x * 0.08 + instWorld.z * 0.07;
        float gust = sin(windPhase) * aSway.y * uSwayAmp;
        float leafAmp = aSway.x * uLeafAmp;
        vec2 leafPhase = transformed.xz * 0.9 + transformed.y * 0.6;
        transformed.x += gust + (sin(windPhase + leafPhase.x) * 0.6 + sin(uWindTime * 3.3 + leafPhase.y + instWorld.x) * 0.4) * leafAmp;
        transformed.z += gust * 0.65 + cos(windPhase * 1.1 + leafPhase.y) * 0.5 * leafAmp;
        transformed.y += sin(uWindTime * 2.7 + leafPhase.x + leafPhase.y) * 0.25 * leafAmp;`
          : `float gust = sin(uWindTime * 2.0 + instWorld.x * 0.08 + instWorld.z * 0.07) * hMask * uSwayAmp;
        transformed.x += gust;
        transformed.z += gust * 0.65;`}
        ${hole ? 'if (uHoleRadius > 0.0) transformed *= smoothstep(uHoleRadius * 0.45, uHoleRadius * 0.9, distance(instWorld.xz, uHoleViewer.xz));' : ''}
        `
      );
    if (!rimOutline) return;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      float celRim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
      outgoingLight *= mix(1.0, 0.48, smoothstep(0.78, 0.96, celRim) * (1.0 - uReal));
      #include <opaque_fragment>
      `
    );
  };
  return mat;
}

/**
 * Tarjetas de pasto y flores (groundCover.js): textura con transparencia recortada, por ambas caras y con viento.
 * tintPetals: el color de cada instancia solo tiñe lo que en la textura no tiene color (los pétalos, casi blancos);
 * el centro amarillo y el tallo verde se quedan como están.
 */
export function createCardFoliageMaterial(windUniform, swayAmp, map, tintPetals, hole = null) {
  const mat = createWindFoliageMaterial(windUniform, swayAmp, THREE.DoubleSide, false, map, !map, hole);
  mat.alphaTest = 0.5;
  // La textura sale algo más oscura que el suelo con el sombreado toon: se aclara para que se funda con él
  mat.color.setScalar(tintPetals ? 1.0 : 1.18);
  const windPatch = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => (tintPetals ? 'wind-card-petals' : 'wind-card') + (hole ? '-hole' : '');
  mat.onBeforeCompile = (shader, renderer) => {
    windPatch(shader, renderer);
    if (!tintPetals) {
      injectGrassRoots(shader);
      return;
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
        float petalSat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, 1.0 - smoothstep(0.08, 0.22, petalSat));
      #endif`
    );
  };
  return mat;
}

/**
 * Material de vegetación con viento, textura y gradiente vertical de luz en vértices ("chunky stylized").
 * leafAmp > 0: viento por vértice (treeSway.js); la geometría tiene que traer el atributo aSway.
 */
export function createTexturedWindFoliageMaterial(windUniform, swayAmp, map, hasVertexColors = true, leafAmp = 0) {
  return createWindFoliageMaterial(windUniform, swayAmp, THREE.FrontSide, true, map, hasVertexColors, null, leafAmp);
}

/**
 * Material sin viento con textura para modelos estáticos: en rocas (165) y troncos (46) aplica relieve PBR 512x512
 * rugoso/musgoso con piso de luz ambiental suave para evitar siluetas negras a contraluz; el resto usa cel-toon.
 */
export function createTexturedStaticMaterial(map, kind = '') {
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
  }
  if (!usesCheapMaterials() && (kind === 'boulders' || kind === 'fallenLogs')) {
    const br = kind === 'boulders' ? MODEL_TEX.rockBumpRoughness() : getCocoraMossyWoodPbr().bumpRough;
    const mat = new THREE.MeshStandardMaterial({
      map: map || (kind === 'boulders' ? MODEL_TEX.rockDiffuse() : getCocoraMossyWoodPbr().map),
      bumpMap: br,
      bumpScale: kind === 'boulders' ? 0.16 : 0.13,
      roughnessMap: br,
      roughness: 0.86,
      metalness: 0.04,
      emissive: kind === 'boulders' ? '#172017' : '#1b150f',
      emissiveIntensity: 0.16
    });
    return kind === 'boulders' ? applyRockRealism(mat) : mat;
  }
  return createCelToonMaterial({ map }, 0.52);
}

export const materialMethods = {
  initSharedMaterialCache() {
    this.windUniform = { value: 0 };
    this.waterTexture = createOpenWaterTexture();
    this.riverFlowTexture = createRiverFlowTexture();
    this.riverBumpRoughTexture = createRiverBumpRoughTexture();
    this.waterNormalTexture = createRiverNormalTexture();
    this.prototypes = createAllInstancedPrototypes();

    // Conjuntos protegidos de recursos compartidos para evitar eliminarlos en disposeObjectTree()
    this.sharedGeometries = new Set(Object.values(this.prototypes));
    this.sharedMaterials = new Set();

    // Materiales compartidos Cel-Shaded y materiales PBR 512x512 rugosos/musgosos para rocas, muros, cercas, barriles y troncos
    this.windMatTall = createWindFoliageMaterial(this.windUniform, 0.032);
    this.windMatLow = createWindFoliageMaterial(this.windUniform, 0.065);
    // Hojas de una sola lámina (helechos): por ambas caras, sin contorno y algo aclaradas, como el pasto
    this.windMatLeaf = createWindFoliageMaterial(this.windUniform, 0.065, THREE.DoubleSide, false);
    this.windMatLeaf.color.setScalar(1.18);
    this.sharedInstancedMat = createCelToonMaterial({ vertexColors: true }, 0.52);
    const rockBumpRough = MODEL_TEX.rockBumpRoughness();
    this.rockInstancedMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: MODEL_TEX.rockDiffuse(),
      bumpMap: rockBumpRough,
      bumpScale: 0.16,
      roughnessMap: rockBumpRough,
      roughness: 0.85,
      metalness: 0.05,
      emissive: '#161e16',
      emissiveIntensity: 0.14
    });
    applyRockRealism(this.rockInstancedMat, { moss: 0.7 });
    if (usesCheapMaterials()) {
      this.stoneWallInstancedMat = this.sharedInstancedMat;
      this.mossyWoodInstancedMat = this.sharedInstancedMat;
    } else {
      const stoneWallPbr = getCocoraMossyStoneWallPbr();
      this.stoneWallInstancedMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: stoneWallPbr.map,
        bumpMap: stoneWallPbr.bumpRough,
        bumpScale: 0.16,
        roughnessMap: stoneWallPbr.bumpRough,
        roughness: 0.88,
        metalness: 0.03,
        emissive: '#161b15',
        emissiveIntensity: 0.12
      });
      applyRockRealism(this.stoneWallInstancedMat, { tile: 1.5, moss: 0.5, joints: true });
      const mossyWoodPbr = getCocoraMossyWoodPbr();
      this.mossyWoodInstancedMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: mossyWoodPbr.map,
        bumpMap: mossyWoodPbr.bumpRough,
        bumpScale: 0.14,
        roughnessMap: mossyWoodPbr.bumpRough,
        roughness: 0.86,
        metalness: 0.04,
        emissive: '#1a150f',
        emissiveIntensity: 0.12
      });
    }
    this.foamInstancedMat = createFoamShaderMaterial(this.windUniform);
    this.sharedMaterials.add(this.windMatTall);
    this.sharedMaterials.add(this.windMatLow);
    this.sharedMaterials.add(this.windMatLeaf);
    this.sharedMaterials.add(this.sharedInstancedMat);
    this.sharedMaterials.add(this.rockInstancedMat);
    this.sharedMaterials.add(this.stoneWallInstancedMat);
    this.sharedMaterials.add(this.mossyWoodInstancedMat);
    this.sharedMaterials.add(this.foamInstancedMat);

    // Pasto denso y flores alrededor del jugador (hojas finas: se ven por ambas caras). Con sus texturas, tarjetas
    // cruzadas con transparencia; si no cargaron, la forma low-poly de colores por vértice
    const coverTex = getGroundCoverTextures();
    // Prueba (?pasto=hojas): hojas sueltas cerca del jugador (grassBlades.js); las matas dejan ahí un hueco
    const bladesRadius = grassBladesRadius(undefined, detectMobile());
    const bladeUniforms = bladesRadius ? createBladeUniforms(bladesRadius) : null;
    this.groundCover = new GroundCover(
      this.scene,
      coverTex.grass
        ? createCardFoliageMaterial(this.windUniform, 0.09, coverTex.grass, false, bladeUniforms)
        : createWindFoliageMaterial(this.windUniform, 0.09, THREE.DoubleSide, true, null, true, bladeUniforms),
      coverTex.flower
        ? createCardFoliageMaterial(this.windUniform, 0.12, coverTex.flower, true)
        : createWindFoliageMaterial(this.windUniform, 0.12, THREE.DoubleSide, false),
      { grass: Boolean(coverTex.grass), flower: Boolean(coverTex.flower) }
    );
    this.grassBlades = bladeUniforms ? new GrassBlades(this.scene, this.groundCover, this.windUniform, getSharedToonGradient(), bladeUniforms) : null;
  }
};
