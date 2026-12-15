// client/js/world/asphaltDetail.js
// Calzadas del Gran Malecón sin pixelado: las texturas de las vías del GLB son chicas (256-512 px) y sin filtro
// anisotrópico, así que de cerca se ven los píxeles y en ángulo se emborronan en escalones. Aquí:
// - todas las texturas de las vías pasan a filtro anisotrópico máximo;
// - encima va un grano de asfalto fino en coordenadas del mundo (una baldosa cada ~3 m, ruido sin costuras), que
//   reemplaza el píxel grande por agregado de verdad cuando se mira de cerca y se desvanece a lo lejos.
import * as THREE from 'three';

/** Mallas de calzada (nombre de la malla, de su padre o del material). */
export const ASPHALT_RE = /asphalt|Asphalt|road|Road|Avenida|avenue|roundabout|Roundabout|parking|Parking|calzada/;
const SKIP_RE = /marking|Marking|stripe|Stripe|paint|Paint|line|Line|CICLORRUTA|cycle|Cycle|curb|Curb|sidewalk|Sidewalk|paver|Paver|adoquin|Adoquin/;

let _detailTex = null;

/** Ruido de agregado sin costuras (512 px): granos claros y oscuros de varios tamaños y algo de mancha. */
function detailTexture() {
  if (_detailTex || typeof document === 'undefined') return _detailTex;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, S, S);
  let seed = 0x61737068;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Pinta repitiendo en los bordes (solo las copias que asoman) para que la baldosa no tenga costura. Sin filtro por
  // punto (el desenfoque del lienzo por cada uno tardaba ~50 s): las manchas son degradados radiales y el grano, puntos
  // nítidos que la mipmap ya suaviza
  const each = (x, y, r, draw) => {
    for (const dx of [-S, 0, S]) {
      if (x + dx + r < 0 || x + dx - r > S) continue;
      for (const dy of [-S, 0, S]) {
        if (y + dy + r < 0 || y + dy - r > S) continue;
        draw(x + dx, y + dy);
      }
    }
  };
  // Manchas grandes y suaves (desgaste)
  for (let i = 0; i < 40; i++) {
    const r = 30 + rnd() * 55;
    const l = rnd() < 0.5 ? 160 : 96;
    each(rnd() * S, rnd() * S, r, (x, y) => {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(${l},${l},${l},0.25)`);
      grad.addColorStop(1, `rgba(${l},${l},${l},0)`);
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  // Agregado: granos de 1 a 3 px
  for (let i = 0; i < 9000; i++) {
    const v = rnd();
    const l = v < 0.5 ? 60 + rnd() * 40 : 170 + rnd() * 60;
    const r = 0.6 + rnd() * 1.8;
    g.fillStyle = `rgba(${l | 0},${l | 0},${l | 0},${0.3 + rnd() * 0.35})`;
    each(rnd() * S, rnd() * S, r, (x, y) => g.fillRect(x - r, y - r, r * 2, r * 2));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 16;
  tex.colorSpace = THREE.NoColorSpace;
  _detailTex = tex;
  return tex;
}

/**
 * Pone el grano fino (en mundo) a un material de calzada. strength: cuánto oscurece/aclara (0-1); tile: metros por
 * baldosa del grano. Se desvanece con la distancia (de lejos queda la textura del modelo).
 */
export function applyAsphaltDetail(mat, { strength = 0.5, tile = 3.2 } = {}) {
  if (!mat || mat.userData.asphaltDetail) return;
  const tex = detailTexture();
  if (!tex) return;
  mat.userData.asphaltDetail = true;
  if (mat.map) mat.map.anisotropy = 16;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.uniforms.uAsphaltDetail = { value: tex };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAsphaltWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAsphaltWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAsphaltWorld;\nuniform sampler2D uAsphaltDetail;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float dCam = distance(cameraPosition, vAsphaltWorld);
  float near = 1.0 - smoothstep(18.0, 70.0, dCam);
  float d1 = texture2D(uAsphaltDetail, vAsphaltWorld.xz / ${tile.toFixed(2)}).r;
  float d2 = texture2D(uAsphaltDetail, vAsphaltWorld.xz / ${(tile * 0.31).toFixed(3)} + 0.37).r;
  float d = mix(d1, d2, 0.4);
  diffuseColor.rgb *= 1.0 + (d - 0.5) * ${(strength * 2).toFixed(2)} * mix(0.35, 1.0, near);
}`
      );
  };
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|asfalto`;
  mat.needsUpdate = true;
}

/** Recorre `root`: filtro anisotrópico máximo en las texturas de las vías y grano fino en sus materiales. */
export function upgradeRoadMaterials(root, maxAniso = 16) {
  const seen = new Set();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const name = `${o.name || ''} ${o.parent?.name || ''}`;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m || seen.has(m)) continue;
      const isRoad = m.userData?.asphalt || (ASPHALT_RE.test(`${name} ${m.name || ''}`) && !SKIP_RE.test(`${o.name || ''} ${m.name || ''}`));
      if (!isRoad) continue;
      seen.add(m);
      for (const t of [m.map, m.normalMap, m.roughnessMap]) {
        if (t && t.anisotropy < maxAniso) {
          t.anisotropy = maxAniso;
          t.needsUpdate = true;
        }
      }
      applyAsphaltDetail(m);
    }
  });
  return seen.size;
}
