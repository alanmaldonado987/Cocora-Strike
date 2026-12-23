// tools/blender/convertir.mjs
// Blender 4.5 no lee EXT_meshopt_compression: los .glb del juego (comprimidos) se descomprimen para Blender y, al volver, se
// comprimen otra vez.
// Uso: node tools/blender/convertir.mjs abrir <juego.glb> <plano.glb>      (descomprime para Blender)
//      node tools/blender/convertir.mjs cerrar <de-blender.glb> <juego.glb> (comprime para el juego)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [modo, entrada, salida] = process.argv.slice(2);
if (!['abrir', 'cerrar'].includes(modo) || !entrada || !salida) throw new Error('uso: convertir.mjs abrir|cerrar <entrada> <salida>');
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(entrada);
if (modo === 'abrir') {
  for (const ext of doc.getRoot().listExtensionsUsed()) if (ext instanceof EXTMeshoptCompression || ext.extensionName === 'EXT_meshopt_compression') ext.dispose();
} else {
  await doc.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
}
await io.write(salida, doc);
console.log(`${modo}: ${salida}`);
