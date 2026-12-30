// tools/meshy_modular.mjs
// Prueba de personaje modular con la API v2 de Meshy: cuerpo base con traje ceñido + el mismo personaje con chaqueta.
// Meshy no separa la ropa del cuerpo (no hay endpoint para eso): genera las dos versiones desde la misma imagen
// (text-to-image en pose A -> image-to-image que solo añade la chaqueta) y tools/meshy_modular_fit.mjs saca la chaqueta.
// Uso: node --env-file=.env tools/meshy_modular.mjs <carpeta> [--hasta img|3d|rig]
// Guarda el avance en <carpeta>/estado.json: al repetir no vuelve a cobrar lo ya hecho.

import fs from 'node:fs';
import path from 'node:path';

const API = 'https://api.meshy.ai/openapi';
const KEY = process.env.MESHY_API_KEY;
if (!KEY) throw new Error('Falta MESHY_API_KEY');
const outDir = process.argv[2];
if (!outDir) throw new Error('Falta la carpeta de salida');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : null;
};

const BODY_PROMPT =
  'Full body 3D game character, front view, adult latin man, athletic build, short black hair, bare head, no hat, ' +
  'no accessories, wearing a tight black long-sleeve compression shirt and tight dark grey full-length compression ' +
  'leggings, black running shoes, bare hands, strict symmetric A-pose with arms straight at 45 degrees from the body, ' +
  'palms facing the thighs, legs straight and slightly apart, neutral face, plain white background, stylized realistic';
const JACKET_PROMPT =
  'Same character, same pose, same camera and same framing. Only add an olive green tactical field jacket with a front ' +
  'zipper, two chest pockets and a stand-up collar, worn closed over the compression shirt. The jacket ends at the hips ' +
  'and its sleeves end at the wrists. Keep the head, hair, hands, leggings and shoes exactly the same. Plain white background.';

async function api(method, url, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + url, {
      method,
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    if (res.status === 429 && attempt < 6) {
      await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${text}`);
    return text ? JSON.parse(text) : {};
  }
}

const taskId = (r) => r.id ?? r.result ?? r.task_id;

async function waitTask(kind, id, label) {
  for (;;) {
    const t = await api('GET', `/v2/tasks/${id}`);
    if (t.status === 'SUCCEEDED') return t;
    if (t.status === 'FAILED' || t.status === 'CANCELED') throw new Error(`${label}: ${t.status} ${JSON.stringify(t.task_error ?? t.error)}`);
    process.stdout.write(`  ${label}: ${t.status} ${t.progress ?? 0}%\n`);
    await new Promise((r) => setTimeout(r, 8000));
  }
}

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`descarga ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

/** Corre una tarea una sola vez: la crea, espera y guarda lo que devuelva `fetchFiles`. */
async function step(state, save, key, kind, create, fetchFiles) {
  const s = (state[key] ??= {});
  if (s.done) return s;
  if (!s.id) {
    s.id = taskId(await api('POST', `/v2/${kind}`, create()));
    save();
  }
  const t = await waitTask(kind, s.id, key);
  s.task = t;
  await fetchFiles(t.output ?? t.result ?? t, s);
  s.credits = t.consumed_credits;
  s.done = true;
  save();
  return s;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const stateFile = path.join(outDir, 'estado.json');
  const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
  const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  const until = arg('hasta') || 'rig';
  const out = (f) => path.join(outDir, f);

  const bodyImg = await step(state, save, 'imgCuerpo', 'text-to-image',
    () => ({ ai_model: 'gpt-image-2', prompt: BODY_PROMPT, pose_mode: 'a-pose', background: 'opaque', aspect_ratio: '3:4' }),
    async (o) => download(o.image_urls[0], out('cuerpo.png')));
  const dressedImg = await step(state, save, 'imgVestido', 'image-to-image',
    () => ({ ai_model: 'gpt-image-2', prompt: JACKET_PROMPT, input_task_id: bodyImg.id, background: 'opaque', aspect_ratio: '3:4' }),
    async (o) => download(o.image_urls[0], out('vestido.png')));
  if (until === 'img') return;

  const to3d = (inputId, polys) => () => ({
    input_task_id: inputId,
    ai_model: 'meshy-7.5',
    pose_mode: 'a-pose',
    should_texture: true,
    texture_model: 'meshy-7',
    enable_pbr: false,
    should_remesh: true,
    topology: 'triangle',
    target_polycount: polys,
    origin_at: 'bottom',
    target_formats: ['glb']
  });
  const body3d = await step(state, save, 'modeloCuerpo', 'image-to-3d', to3d(bodyImg.id, 12000),
    async (o) => download(o.model_urls.glb, out('cuerpo_modelo.glb')));
  await step(state, save, 'modeloVestido', 'image-to-3d', to3d(dressedImg.id, 20000),
    async (o) => download(o.model_urls.glb, out('vestido_modelo.glb')));
  if (until === '3d') return;

  await step(state, save, 'rigCuerpo', 'rigging',
    () => ({ input_task_id: body3d.id, animation_type: 'biped', skeleton_template: 'mixamo', height_meters: 1.75 }),
    async (o) => {
      await download(o.rigged_character_glb_url, out('cuerpo_rig.glb'));
      const anim = o.basic_animations ?? {};
      if (anim.walking_glb_url) await download(anim.walking_glb_url, out('cuerpo_caminar.glb'));
      if (anim.running_glb_url) await download(anim.running_glb_url, out('cuerpo_correr.glb'));
    });

  const total = Object.values(state).reduce((n, s) => n + (s.credits ?? 0), 0);
  console.log(`Listo. Créditos usados: ${total}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
