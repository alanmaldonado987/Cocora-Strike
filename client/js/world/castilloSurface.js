// client/js/world/castilloSurface.js
// Superficies del Castillo San Felipe: tres retoques al material estándar de three, por `onBeforeCompile`.
//   1. Luz de ambiente más fuerte. Las murallas que no miran al sol quedaban casi negras, con el corte muy duro contra
//      las que sí: se multiplica solo la luz indirecta (cielo y suelo), así que de noche sigue siendo de noche.
//   2. Relieve con paralaje (parallax occlusion mapping): la textura se desplaza según desde dónde se mira y las juntas
//      entre sillares se ven hundidas de verdad. La altura viene en el canal rojo de la textura de rugosidad
//      (tools/colombia/glb.mjs). Solo cerca: se apaga con la distancia, que es donde cuesta y no se nota.
//   3. Mapa de detalle: un grano fino que se repite cada medio metro y se suma de cerca al color y a la normal, para que
//      la piedra no se vea borrosa al pegarse a un muro.
// Solo dibujo. Lo aplica scenarioPieces.js a los materiales `castillo_…`.

import * as THREE from 'three';

/**
 * Por cuánto se multiplica la luz de ambiente, por canal: más en el rojo que en el azul, porque la del cielo es azulada
 * y dejaba la piedra a la sombra gris en vez de arena.
 */
export const CASTLE_AMBIENT = Object.freeze([2.25, 2.0, 1.6]);
/** Distancias (m) a las que el paralaje y el detalle se van apagando hasta desaparecer. */
const PARALLAX_FADE = Object.freeze([8, 22]);
const DETAIL_FADE = Object.freeze([5, 20]);

let detailTex = null;
/** Grano de piedra de 256 px que se repite sin costura: R, cuánto aclara u oscurece; G y B, la normal (x, y). */
export function castleDetailTexture() {
  if (detailTex) return detailTex;
  const S = 256;
  // Ruido de valor en cuatro octavas, periódico en S
  const rnd = (x, y, o) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(o + 1, 2147483647)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const height = new Float32Array(S * S);
  for (let o = 0; o < 4; o++) {
    const cells = 16 << o, amp = 0.5 / (1 << o), step = S / cells;
    for (let y = 0; y < S; y++) {
      const gy = y / step, y0 = Math.floor(gy), fy = gy - y0, sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < S; x++) {
        const gx = x / step, x0 = Math.floor(gx), fx = gx - x0, sx = fx * fx * (3 - 2 * fx);
        const a = rnd(x0 % cells, y0 % cells, o), b = rnd((x0 + 1) % cells, y0 % cells, o);
        const c = rnd(x0 % cells, (y0 + 1) % cells, o), d = rnd((x0 + 1) % cells, (y0 + 1) % cells, o);
        height[y * S + x] += ((a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy) * amp;
      }
    }
  }
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const at = (px, py) => height[((py + S) % S) * S + ((px + S) % S)];
      const i = (y * S + x) * 4;
      data[i] = Math.max(0, Math.min(255, (at(x, y) / 0.9375) * 255));
      data[i + 1] = Math.max(0, Math.min(255, 127.5 + (at(x - 1, y) - at(x + 1, y)) * 900));
      data[i + 2] = Math.max(0, Math.min(255, 127.5 + (at(x, y - 1) - at(x, y + 1)) * 900));
      data[i + 3] = 255;
    }
  }
  detailTex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  detailTex.wrapS = detailTex.wrapT = THREE.RepeatWrapping;
  detailTex.magFilter = THREE.LinearFilter;
  detailTex.minFilter = THREE.LinearMipmapLinearFilter;
  detailTex.generateMipmaps = true;
  detailTex.anisotropy = 4;
  detailTex.needsUpdate = true;
  return detailTex;
}

/** Los trozos de sombreado de three con la coordenada de textura cambiada por la que deja el paralaje. */
const withCastleUv = (chunk) => THREE.ShaderChunk[chunk].replace(/v(Roughness|Metalness|Normal)MapUv/g, 'castleUv');

const PARS = /* glsl */ `
uniform vec3 uCastleAmbient;
uniform float uCastleParallax;
uniform sampler2D uCastleDetail;
uniform float uCastleDetailScale;
vec2 castleUv;
vec4 castleDetail = vec4( 0.5, 0.5, 0.5, 0.0 );
`;

const MAP = /* glsl */ `
#ifdef USE_MAP
	castleUv = vMapUv;
	float castleDist = length( vViewPosition );
	#if defined( CASTLE_POM ) && defined( USE_ROUGHNESSMAP )
	{
		// Marco tangente por derivadas (el mismo de getTangentFrame de three) y vista en ese marco
		vec3 cN = normalize( vNormal ) * ( gl_FrontFacing ? 1.0 : - 1.0 );
		vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition );
		vec2 st0 = dFdx( vMapUv ), st1 = dFdy( vMapUv );
		vec3 q1perp = cross( q1, cN ), q0perp = cross( cN, q0 );
		vec3 cT = q1perp * st0.x + q0perp * st1.x, cB = q1perp * st0.y + q0perp * st1.y;
		float det = max( dot( cT, cT ), dot( cB, cB ) );
		float fade = 1.0 - smoothstep( ${PARALLAX_FADE[0].toFixed(1)}, ${PARALLAX_FADE[1].toFixed(1)}, castleDist );
		if ( det > 0.0 && fade > 0.01 ) {
			float inv = inversesqrt( det );
			vec3 cV = normalize( vViewPosition );
			vec3 vt = vec3( dot( cV, cT * inv ), dot( cV, cB * inv ), dot( cV, cN ) );
			if ( vt.z > 0.02 ) {
				// Más capas cuanto más rasante la mirada; el desplazamiento total, acotado para que no se rompa de canto
				float layers = mix( 12.0, 5.0, vt.z );
				vec2 dUv = vt.xy / max( vt.z, 0.3 ) * uCastleParallax * fade / layers;
				float dDepth = 1.0 / layers, depth = 0.0;
				vec2 cur = vMapUv;
				float h = 1.0 - textureGrad( roughnessMap, cur, st0, st1 ).r, prev = h;
				for ( int i = 0; i < 12; i ++ ) {
					if ( depth >= h ) break;
					cur -= dUv;
					prev = h;
					h = 1.0 - textureGrad( roughnessMap, cur, st0, st1 ).r;
					depth += dDepth;
				}
				// Entre la última capa por encima y la primera por debajo, donde se cruzan
				float after = h - depth, before = prev - ( depth - dDepth );
				castleUv = mix( cur, cur + dUv, clamp( after / ( after - before - 1e-5 ), 0.0, 1.0 ) );
			}
		}
	}
	#endif
	vec4 sampledDiffuseColor = texture2D( map, castleUv );
	diffuseColor *= sampledDiffuseColor;
	#ifdef CASTLE_DETAIL
		castleDetail = texture2D( uCastleDetail, castleUv * uCastleDetailScale );
		castleDetail.a = 1.0 - smoothstep( ${DETAIL_FADE[0].toFixed(1)}, ${DETAIL_FADE[1].toFixed(1)}, castleDist );
		diffuseColor.rgb *= mix( 1.0, 0.7 + castleDetail.r * 0.6, castleDetail.a );
	#endif
#endif
`;

const DETAIL_NORMAL = /* glsl */ `
#if defined( CASTLE_DETAIL ) && defined( USE_NORMALMAP_TANGENTSPACE )
	normal = normalize( normal + tbn * vec3( ( castleDetail.gb * 2.0 - 1.0 ) * 0.45 * castleDetail.a, 0.0 ) );
#endif
`;

/**
 * Retoca un material estándar del castillo. Sin textura de color no hace nada más que subir la luz de ambiente.
 * @param {THREE.MeshStandardMaterial} mat
 * @param {{ parallax?: number, detailScale?: number, ambient?: readonly number[] }} [opts] parallax: hondura del relieve en
 *   unidades de textura (metros de hondura × vueltas de textura por metro); 0 lo apaga. detailScale: cuántas veces
 *   cabe el grano en una vuelta de la textura; 0 lo apaga
 */
export function enhanceCastleMaterial(mat, { parallax = 0, detailScale = 0, ambient = CASTLE_AMBIENT } = {}) {
  if (!mat || !mat.isMeshStandardMaterial || mat.userData.castleSurface) return mat;
  const pom = parallax > 0 && Boolean(mat.map && mat.roughnessMap);
  const detail = detailScale > 0 && Boolean(mat.map);
  mat.userData.castleSurface = true;
  mat.defines = { ...mat.defines, ...(pom ? { CASTLE_POM: '' } : {}), ...(detail ? { CASTLE_DETAIL: '' } : {}) };
  const uniforms = {
    uCastleAmbient: { value: new THREE.Vector3(ambient[0], ambient[1], ambient[2]) },
    uCastleParallax: { value: parallax },
    uCastleDetail: { value: detail ? castleDetailTexture() : null },
    uCastleDetailScale: { value: detailScale }
  };
  mat.userData.castleUniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${PARS}\nvoid main() {`)
      .replace('#include <map_fragment>', MAP)
      .replace('#include <roughnessmap_fragment>', withCastleUv('roughnessmap_fragment'))
      .replace('#include <metalnessmap_fragment>', withCastleUv('metalnessmap_fragment'))
      .replace('#include <normal_fragment_maps>', `${withCastleUv('normal_fragment_maps')}\n${DETAIL_NORMAL}`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse *= uCastleAmbient;');
  };
  // Programa propio: sin esta llave three podría reusar el del material sin retocar
  mat.customProgramCacheKey = () => `castillo|${pom ? 'pom' : ''}|${detail ? 'det' : ''}`;
  mat.needsUpdate = true;
  return mat;
}

/**
 * Qué lleva cada material del modelo (por su nombre en el .glb): relieve en murallas, pisos y calle; grano fino en
 * esos y en la madera; el resto solo la luz de ambiente. `fine`: false en calidades bajas (sin relieve ni detalle).
 * @param {THREE.Material} mat
 * @param {boolean} fine
 */
export function enhanceCastleByName(mat, fine) {
  const name = mat?.name || '';
  if (!name.startsWith('castillo_')) return mat;
  // hondura (m) × vueltas de textura por metro (tools/bake_castillo.mjs: murallas 1/3,2; pisos 1/4; calle 1/7)
  const table = { castillo_piedra: [0.05 / 3.2, 6.4], castillo_piso_sinsombra: [0.03 / 4, 8], castillo_calle_sinsombra: [0.02 / 7, 14], castillo_madera: [0, 2.8] };
  const [parallax, detailScale] = table[name] ?? [0, 0];
  return enhanceCastleMaterial(/** @type {any} */ (mat), fine ? { parallax, detailScale } : {});
}
