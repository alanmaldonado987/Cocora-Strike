// client/js/player/reticleMaterial.js
// Retícula proyectada al infinito en el vidrio de las miras (punto rojo, réflex, holográfica y ópticas abiertas).
// Como en una mira real (y en los shooters modernos), el punto se dibuja donde cae la línea del eje óptico: en cada
// fragmento del vidrio se mide el ángulo entre la dirección de vista y ese eje. Así el punto NO se mueve sobre el blanco
// aunque el arma se balancee, y se sale del vidrio si el ojo no está alineado con la mira.
// La holográfica además solo se ve dentro de su "caja de ojo" y tiene un leve granulado.
import * as THREE from 'three';

/** Tipos de retícula que sabe dibujar el shader (ids de shared/sights.js). */
export const SHADER_RETICLES = Object.freeze({ dot: 0, reflex: 1, circle_dot: 2, cross_thin: 3, post_ticks: 4 });

const _m = new THREE.Matrix4();
const _axis = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _center = new THREE.Vector3();
const _perp = new THREE.Vector3();

const VERT = /* glsl */ `
varying vec3 vViewPos;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

// Tamaños angulares en radianes (exagerados respecto a los MOA reales para que se lean en pantalla, como en los juegos)
const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform int uType;
uniform vec3 uAxis;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uVis;
varying vec3 vViewPos;

float disc(float r, float rad, float px) { return 1.0 - smoothstep(rad - px, rad + px, r); }
float lineH(vec2 a, float y, float x0, float x1, float w, float px) {
  float inX = step(x0, a.x) * step(a.x, x1);
  return inX * (1.0 - smoothstep(w - px, w + px, abs(a.y - y)));
}
float lineV(vec2 a, float x, float y0, float y1, float w, float px) {
  float inY = step(y0, a.y) * step(a.y, y1);
  return inY * (1.0 - smoothstep(w - px, w + px, abs(a.x - x)));
}

void main() {
  vec3 d = normalize(vViewPos);
  float az = dot(d, uAxis);
  if (az <= 0.0) discard;
  vec2 a = vec2(dot(d, uRight), dot(d, uUp)) / az;
  float r = length(a);
  float px = max(fwidth(r), 1e-5);
  float v = 0.0;
  if (uType == 0) {
    // Punto rojo: punto sólido pequeño con un halo tenue
    v = max(disc(r, 0.0042, px), 0.25 * disc(r, 0.008, px * 3.0));
  } else if (uType == 1) {
    // Réflex: punto algo más grande
    v = max(disc(r, 0.0058, px), 0.2 * disc(r, 0.011, px * 3.0));
  } else if (uType == 2) {
    // Holográfica: anillo grande + punto central + 4 marcas; algo difusa y granulada
    float ring = 1.0 - smoothstep(0.0012 - px, 0.0012 + px * 1.6, abs(r - 0.026));
    float ticks = lineV(a, 0.0, 0.026, 0.032, 0.0011, px) + lineV(a, 0.0, -0.032, -0.026, 0.0011, px)
      + lineH(a, 0.0, 0.026, 0.032, 0.0011, px) + lineH(a, 0.0, -0.032, -0.026, 0.0011, px);
    v = max(max(ring, disc(r, 0.0019, px)), clamp(ticks, 0.0, 1.0));
    float grain = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
    v *= 0.78 + 0.22 * grain;
  } else if (uType == 3) {
    // 1.5x: cruz fina con hueco y punto
    float lines = lineH(a, 0.0, -0.06, -0.006, 0.0007, px) + lineH(a, 0.0, 0.006, 0.06, 0.0007, px)
      + lineV(a, 0.0, -0.06, -0.006, 0.0007, px) + lineV(a, 0.0, 0.006, 0.06, 0.0007, px);
    v = max(clamp(lines, 0.0, 1.0), disc(r, 0.0022, px));
  } else {
    // 2x: poste inferior grueso, brazos laterales y marcas de caída (BDC)
    float post = lineV(a, 0.0, -0.07, -0.004, 0.0016, px);
    float arms = lineH(a, 0.0, -0.07, -0.012, 0.0009, px) + lineH(a, 0.0, 0.012, 0.07, 0.0009, px);
    float bdc = lineH(a, -0.012, -0.006, 0.006, 0.0007, px) + lineH(a, -0.022, -0.005, 0.005, 0.0007, px)
      + lineH(a, -0.032, -0.004, 0.004, 0.0007, px);
    v = max(clamp(post + arms + bdc, 0.0, 1.0), disc(r, 0.0022, px));
  }
  v *= uVis;
  if (v < 0.01) discard;
  gl_FragColor = vec4(uColor * (1.0 + v * 0.6), v);
}`;

/**
 * Material de la retícula para una mira (uno por mira montada: sus uniformes dependen de dónde está).
 * @param {string} reticleId id de shared/sights.js
 * @param {string} color
 * @param {{ eyeBox?: number }} [opts] eyeBox: radio (m) de la caja de ojo; fuera de ella la retícula se apaga (holo)
 */
export function createReticleMaterial(reticleId, color, opts = {}) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uType: { value: SHADER_RETICLES[reticleId] ?? 0 },
      uAxis: { value: new THREE.Vector3(0, 0, -1) },
      uRight: { value: new THREE.Vector3(1, 0, 0) },
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uVis: { value: 1 }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false
  });
  mat.userData.eyeBox = opts.eyeBox || 0;
  return mat;
}

/**
 * Malla del vidrio que lleva la retícula: un plano (ancho × alto, m) perpendicular al eje +Z de la mira. Antes de
 * dibujarse calcula el eje óptico en el espacio de la cámara (sin asignar memoria).
 */
export function createReticleGlass(width, height, reticleId, color, opts) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), createReticleMaterial(reticleId, color, opts));
  mesh.renderOrder = 10;
  mesh.userData.isOptic = true;
  mesh.userData.isReticle = true;
  mesh.onBeforeRender = (renderer, scene, camera) => {
    const u = mesh.material.uniforms;
    _m.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
    // Eje óptico = +Z de la mira (hacia la boca). El vidrio va girado 180° (mira hacia el ojo): en su espacio es -Z
    _axis.set(0, 0, -1).transformDirection(_m);
    _up.set(0, 1, 0).transformDirection(_m);
    _right.crossVectors(_axis, _up).normalize();
    _up.crossVectors(_right, _axis).normalize();
    u.uAxis.value.copy(_axis);
    u.uRight.value.copy(_right);
    u.uUp.value.copy(_up);
    const box = mesh.material.userData.eyeBox;
    if (box > 0) {
      // Distancia del ojo (origen de la cámara) a la recta del eje óptico que pasa por el vidrio
      _center.setFromMatrixPosition(_m);
      _perp.copy(_center).addScaledVector(_axis, -_center.dot(_axis));
      const off = _perp.length();
      u.uVis.value = 1 - Math.min(1, Math.max(0, (off - box) / box));
    }
  };
  return mesh;
}
