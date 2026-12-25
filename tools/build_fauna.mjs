// tools/build_fauna.mjs
// Arma los .glb de la fauna con huesos a partir de lo que deja tools/meshy_fauna.mjs: un archivo por animal con su
// malla, su esqueleto y todos sus clips (walk, run, idle, attack, graze, rest), textura a 1024 px y compresión meshopt.
// Uso: node tools/build_fauna.mjs "Modelos 3D/Fauna Meshy" [--ids jaguar,bear]
// Salida: client/assets/models/wildlife/<id>_rig.glb

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const CLIPS = ['walk', 'run', 'idle', 'attack', 'graze', 'rest'];
const srcDir = process.argv[2];
if (!srcDir) throw new Error('Falta la carpeta con los archivos de Meshy');
const idsArg = process.argv.indexOf('--ids');
const outDir = 'client/assets/models/wildlife';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const ids = idsArg > 0
  ? process.argv[idsArg + 1].split(',')
  : [...new Set(fs.readdirSync(srcDir).map((f) => /^(.+)_walk\.glb$/.exec(f)?.[1]).filter(Boolean))];

for (const id of ids) {
  const files = CLIPS.map((c) => [c, path.join(srcDir, `${id}_${c}.glb`)]).filter(([, f]) => fs.existsSync(f));
  if (!files.length) {
    console.warn(`${id}: sin clips`);
    continue;
  }
  const [baseClip, baseFile] = files[0];
  const doc = await io.read(baseFile);
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0];
  const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
  root.listAnimations()[0].setName(baseClip);

  for (const [clip, file] of files.slice(1)) {
    const other = await io.read(file);
    const src = other.getRoot().listAnimations()[0];
    const anim = doc.createAnimation(clip);
    const samplers = new Map();
    for (const ch of src.listChannels()) {
      const node = byName.get(ch.getTargetNode().getName());
      if (!node) continue;
      const s = ch.getSampler();
      let sampler = samplers.get(s);
      if (!sampler) {
        const copy = (acc) => doc.createAccessor().setType(acc.getType()).setArray(acc.getArray().slice()).setBuffer(buffer);
        sampler = doc.createAnimationSampler().setInput(copy(s.getInput())).setOutput(copy(s.getOutput())).setInterpolation(s.getInterpolation());
        samplers.set(s, sampler);
        anim.addSampler(sampler);
      }
      anim.addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(ch.getTargetPath()).setSampler(sampler));
    }
  }

  // Los huesos no cambian de tamaño: fuera los canales de escala
  for (const anim of root.listAnimations()) {
    for (const ch of anim.listChannels()) {
      if (ch.getTargetPath() !== 'scale') continue;
      const s = ch.getSampler();
      ch.dispose();
      if (!s.listParents().some((p) => p.propertyType === 'AnimationChannel')) s.dispose();
    }
  }

  // Aviso si el animal no mira a +Z o si un clip arrastra la cadera (el juego mueve al animal, no el clip)
  const head = byName.get('head')?.getWorldTranslation();
  const tail = byName.get('hips')?.getWorldTranslation();
  const facing = head && tail ? (head[2] > tail[2] ? '+Z' : '-Z') : '?';
  const drift = [];
  for (const anim of root.listAnimations()) {
    for (const ch of anim.listChannels()) {
      const n = ch.getTargetNode().getName();
      if (ch.getTargetPath() !== 'translation' || (n !== 'root' && n !== 'hips')) continue;
      const out = ch.getSampler().getOutput();
      const a = out.getElement(0, []);
      const b = out.getElement(out.getCount() - 1, []);
      const d = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (d > 0.05) drift.push(`${anim.getName()}/${n} ${d.toFixed(2)} m`);
    }
  }

  // Textura a 1024 px. En un proceso aparte: sharp choca con la copia que carga @gltf-transform/functions
  for (const tex of root.listTextures()) {
    const r = spawnSync(process.execPath, ['-e', "const c=[];process.stdin.on('data',d=>c.push(d)).on('end',async()=>{const sharp=require('sharp');process.stdout.write(await sharp(Buffer.concat(c)).resize(1024,1024,{fit:'inside'}).jpeg({quality:84}).toBuffer())})"], { input: Buffer.from(tex.getImage()), maxBuffer: 64 << 20 });
    if (r.status !== 0 || !r.stdout.length) throw new Error(`textura: ${r.stderr}`);
    tex.setImage(new Uint8Array(r.stdout)).setMimeType('image/jpeg');
  }
  await doc.transform(
    resample(),
    prune(),
    dedup(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' })
  );
  const out = path.join(outDir, `${id}_rig.glb`);
  await io.write(out, doc);
  console.log(`${id}: ${root.listAnimations().map((a) => a.getName()).join(', ')} | mira a ${facing} | ${(fs.statSync(out).size / 1024).toFixed(0)} KB${drift.length ? ` | arrastre: ${drift.join(', ')}` : ''}`);
}
