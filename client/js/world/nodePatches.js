// client/js/world/nodePatches.js
// Equivalentes TSL de los parches de shader (onBeforeCompile) para WebGPURenderer, que no ejecuta GLSL propio.
// WebGPURenderer convierte cada material clásico a su versión de nodos (library.fromMaterial) copiando sus
// propiedades; aquí se engancha esa conversión para los materiales marcados:
//  - userData.celRim: contorno cel-shaded (materials.js), aplicado a la luz antes de la niebla, como en GLSL.
//  - userData.pbrFromAttribute: rugosidad y metalicidad por vértice (materialConsolidation.js).
// Sin equivalente todavía (en este modo quedan quietos): el viento de la vegetación y el pulso de la espuma.

import { attribute, vec4, float, abs, dot, normalView, positionViewDirection, mix, smoothstep } from 'three/tsl';

/** @param {any} nodeMaterial @param {number} rimStrength */
function applyCelRim(nodeMaterial, rimStrength) {
  const celRim = float(1).sub(abs(dot(normalView, positionViewDirection)));
  const factor = mix(float(1), float(1 - rimStrength), smoothstep(0.76, 0.96, celRim));
  const baseSetupOutput = nodeMaterial.setupOutput.bind(nodeMaterial);
  // setupOutput recibe vec4(luz saliente, alfa) ANTES de la niebla: mismo punto que '#include <opaque_fragment>'
  nodeMaterial.setupOutput = (builder, outputNode) => baseSetupOutput(builder, vec4(outputNode.rgb.mul(factor), outputNode.a));
}

/** @param {any} nodeMaterial */
function applyPbrFromAttribute(nodeMaterial) {
  const rm = attribute('pbrRM', 'vec2');
  nodeMaterial.roughnessNode = rm.x;
  nodeMaterial.metalnessNode = rm.y;
}

/**
 * Engancha la conversión de materiales del renderer.
 * @param {any} renderer WebGPURenderer ya inicializado
 */
export function installNodePatches(renderer) {
  const library = renderer.library;
  const baseFromMaterial = library.fromMaterial.bind(library);
  const cache = new WeakMap();
  library.fromMaterial = (material) => {
    if (material.isNodeMaterial) return material;
    const ud = material.userData || {};
    if (ud.celRim === undefined && !ud.pbrFromAttribute) return baseFromMaterial(material);
    // Una sola versión de nodos por material: el renderer reconstruye por objeto y así comparten programa
    let nm = cache.get(material);
    if (nm && nm.version === material.version) return nm;
    nm = baseFromMaterial(material);
    if (!nm) return nm;
    if (ud.celRim !== undefined) applyCelRim(nm, ud.celRim);
    if (ud.pbrFromAttribute) applyPbrFromAttribute(nm);
    cache.set(material, nm);
    return nm;
  };
}
