// tools/meshy_fauna.mjs
// Genera la fauna de cuatro patas en Meshy: modelo con textura, esqueleto de cuadrúpedo y sus animaciones.
// Uso: MESHY_API_KEY=... node tools/meshy_fauna.mjs <carpeta de salida> [--ids jaguar,bear] [--hasta gen|rig|anim]
// Guarda el avance en <salida>/estado.json: si se corta, al repetir no vuelve a pagar lo ya hecho.
// Después: node tools/build_fauna.mjs <carpeta de salida> (une los clips y deja los .glb del juego).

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

const STYLE = 'full body, standing on all four legs in a neutral pose, legs clearly separated, side-symmetric, stylized low poly cartoon game animal, flat clean colors, single animal, no base';
/** Animaciones de la biblioteca de Meshy (cualquier clip de cuadrúpedo sirve en cualquier esqueleto de cuadrúpedo). */
export const FAUNA = {
  jaguar: {
    prompt: `Jaguar, muscular big cat, golden yellow coat with black rosette spots, cream belly, long tail, ${STYLE}`,
    actions: { walk: 1209, run: 1189, idle: 1182, attack: 1196, rest: 1188 }
  },
  bear: {
    prompt: `Andean spectacled bear, black shaggy fur, cream markings around the eyes, muzzle and chest, short tail, heavy body, ${STYLE}`,
    actions: { walk: 1063, run: 1062, idle: 1066, attack: 1196, graze: 1151 }
  },
  tapir: {
    prompt: `Mountain tapir, dark brown woolly fur, white lips, short flexible trunk snout, rounded ears with white tips, stocky body, ${STYLE}`,
    actions: { walk: 1063, run: 1062, idle: 1066, graze: 1096, rest: 1188 }
  },
  capybara: {
    // Con «short legs» Meshy no reconocía el esqueleto de cuadrúpedo: las patas van largas y bien separadas del vientre
    prompt: `Capybara, large rodent, reddish brown fur, blunt square muzzle, small ears, standing tall on four long clearly visible legs, belly high above the ground, ${STYLE}`,
    actions: { walk: 1107, run: 1106, idle: 1104, graze: 1096, rest: 1060 }
  }
};

async function api(method, url, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + url, {
      method,
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    if (res.status === 429 && attempt < 5) {
      await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${text}`);
    return text ? JSON.parse(text) : {};
  }
}

async function waitTask(url, label) {
  for (;;) {
    const t = await api('GET', url);
    if (t.status === 'SUCCEEDED') return t;
    if (t.status === 'FAILED' || t.status === 'CANCELED') throw new Error(`${label}: ${t.status} ${JSON.stringify(t.task_error)}`);
    process.stdout.write(`  ${label}: ${t.status} ${t.progress ?? 0}%\n`);
    await new Promise((r) => setTimeout(r, 10000));
  }
}

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`descarga ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const stateFile = path.join(outDir, 'estado.json');
  const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
  const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  const ids = (arg('ids') || Object.keys(FAUNA).join(',')).split(',');
  const until = arg('hasta') || 'anim';

  for (const id of ids) {
    const spec = FAUNA[id];
    if (!spec) throw new Error(`Animal desconocido: ${id}`);
    const s = (state[id] ??= {});
    console.log(`== ${id}`);

    if (!s.genId) {
      const r = await api('POST', '/v2/text-to-3d', {
        prompt: spec.prompt,
        ai_model: 'latest',
        texture_model: 'meshy-7',
        enable_pbr: false,
        should_remesh: true,
        topology: 'triangle',
        target_polycount: 12000,
        target_formats: ['glb'],
        origin_at: 'bottom'
      });
      s.genId = r.result ?? r.id;
      save();
    }
    if (!s.genDone) {
      const t = await waitTask(`/v2/tasks/${s.genId}`, 'modelo');
      const url = (t.output ?? t).model_urls?.glb;
      if (!url) throw new Error(`Sin glb: ${JSON.stringify(t).slice(0, 600)}`);
      await download(url, path.join(outDir, `${id}_modelo.glb`));
      s.genDone = true;
      s.genCredits = t.consumed_credits;
      save();
    }
    if (until === 'gen') continue;

    if (!s.rigId) {
      const r = await api('POST', '/v1/rigging', { input_task_id: s.genId, animation_type: 'quadruped' });
      s.rigId = r.result;
      save();
    }
    if (!s.rigDone) {
      const t = await waitTask(`/v1/rigging/${s.rigId}`, 'esqueleto');
      await download(t.result.rigged_character_glb_url, path.join(outDir, `${id}_rig.glb`));
      s.rigDone = true;
      save();
    }
    if (until === 'rig') continue;

    s.anims ??= {};
    for (const [name, actionId] of Object.entries(spec.actions)) {
      const a = (s.anims[name] ??= {});
      if (a.done) continue;
      if (!a.id) {
        const r = await api('POST', '/v1/animations', { rig_task_id: s.rigId, action_id: actionId });
        a.id = r.result;
        save();
      }
      const t = await waitTask(`/v1/animations/${a.id}`, name);
      await download(t.result.animation_glb_url, path.join(outDir, `${id}_${name}.glb`));
      a.done = true;
      save();
    }
  }
  const bal = await api('GET', '/v1/balance');
  console.log('Saldo:', bal.balance);
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('meshy_fauna.mjs')) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
