// tools/weapon_metal_from_color.mjs
// Metal y rugosidad de un arma de Meshy a partir de su color. Los modelos de text-to-3d traen el mapa de metal casi a
// cero (el fusil de ráfagas, 97 % no metálico) y la rugosidad baja (0.33-0.49): con el entorno de la primera persona
// (client/js/player/fpWeaponMaterial.js) toda el arma reflejaba como polímero barnizado, "de plástico". Aquí:
//   - lo oscuro y sin color (acero pavonado, cañón, cerrojo, correderas, tornillería) pasa a metálico y satinado;
//   - lo que tiene color (polímero verde o arena, madera) queda dieléctrico y mate;
//   - lo que ya era metálico en el modelo se conserva.
// Solo cambia la textura de metal/rugosidad (canales G = rugosidad, B = metal), del mismo tamaño y formato.
//
// Uso: node tools/weapon_metal_from_color.mjs <entrada.glb> <salida.glb>
// Se puede repetir sin efecto: la salida queda marcada (extras.metalFromColor) y una entrada marcada se copia igual.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

/** Umbrales sobre el color (sRGB 0..1). */
export const METAL_RULES = Object.freeze({
  steelMaxSat: 0.09, // saturación (máx − mín) por debajo de la cual el color se lee como acero
  steelMaxLuma: 0.42, // más claro que esto es pintura gris o polímero claro, no acero
  steelMetal: 0.85,
  steelRough: [0.32, 0.5], // de lo más oscuro (pavón aceitado) a lo más claro (gastado)
  polymerRough: 0.68, // polímero y madera: mate
  edge: 0.04 // ancho de la transición (suaviza los bordes de las zonas)
});

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Metal y rugosidad de un texel según su color y lo que traía el modelo. Lógica pura.
 * @param {number} r @param {number} g @param {number} b color sRGB 0..1
 * @param {number} rough0 @param {number} metal0 valores originales 0..1
 * @returns {[number, number]} [rugosidad, metal]
 */
export function metalFromColor(r, g, b, rough0, metal0) {
  const R = METAL_RULES;
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const steel = (1 - smooth(R.steelMaxSat - R.edge, R.steelMaxSat + R.edge, sat)) * (1 - smooth(R.steelMaxLuma - R.edge, R.steelMaxLuma + R.edge, luma));
  const metal = Math.max(metal0, steel * R.steelMetal);
  const steelRough = R.steelRough[0] + (R.steelRough[1] - R.steelRough[0]) * Math.min(1, luma / R.steelMaxLuma);
  const polyRough = Math.max(rough0, R.polymerRough);
  // Lo que ya era metálico conserva su rugosidad
  const rough = metal0 > 0.5 ? rough0 : polyRough + (steelRough - polyRough) * steel;
  return [rough, metal];
}

async function main() {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) {
    console.error('Uso: node tools/weapon_metal_from_color.mjs <entrada.glb> <salida.glb>');
    process.exit(1);
  }
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(input);
  let changed = 0;
  for (const mat of doc.getRoot().listMaterials()) {
    if (mat.getExtras()?.metalFromColor) continue;
    const base = mat.getBaseColorTexture();
    const mr = mat.getMetallicRoughnessTexture();
    if (!base || !mr) continue;
    const [w, h] = mr.getSize();
    const mrImg = await sharp(Buffer.from(mr.getImage())).ensureAlpha().raw().toBuffer();
    const baseImg = await sharp(Buffer.from(base.getImage())).resize(w, h, { fit: 'fill' }).removeAlpha().raw().toBuffer();
    const out = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const [rough, metal] = metalFromColor(baseImg[i * 3] / 255, baseImg[i * 3 + 1] / 255, baseImg[i * 3 + 2] / 255, mrImg[i * 4 + 1] / 255, mrImg[i * 4 + 2] / 255);
      out[i * 3] = mrImg[i * 4]; // R (oclusión, si la trae) sin tocar
      out[i * 3 + 1] = Math.round(rough * 255);
      out[i * 3 + 2] = Math.round(metal * 255);
    }
    let img = sharp(out, { raw: { width: w, height: h, channels: 3 } });
    img = mr.getMimeType() === 'image/png' ? img.png() : mr.getMimeType() === 'image/webp' ? img.webp({ quality: 92 }) : img.jpeg({ quality: 92 });
    mr.setImage(new Uint8Array(await img.toBuffer()));
    mat.setMetallicFactor(1).setRoughnessFactor(1);
    mat.setExtras({ ...mat.getExtras(), metalFromColor: true });
    changed++;
  }
  await io.write(output, doc);
  console.log(`${output}: ${changed} material(es) con metal desde el color`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) await main();
