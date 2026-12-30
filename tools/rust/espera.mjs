// tools/rust/espera.mjs
// Lo que npm start y npm run dev miran del servidor que ya está corriendo: en qué puerto y cuánta gente tiene.
// npm run dev no reinicia con gente jugando: el cambio queda pendiente hasta que sale la última persona (Enter lo fuerza).

import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

/** El puerto del servidor, como lo lee él: la variable del sistema, la del archivo .env o el 3000. */
export function puertoDe(root, env = process.env) {
  let delArchivo;
  try {
    delArchivo = parseEnv(fs.readFileSync(path.join(root, '.env'), 'utf8')).PORT;
  } catch {
    delArchivo = undefined; // sin .env
  }
  return Number(env.PORT || delArchivo) || 3000;
}

/** ¿Hay que esperar para reiniciar? `salud` es lo que contesta /health, o null si no contesta (caído o arrancando). */
export function hayGente(salud) {
  return (Number(salud?.humans) || 0) > 0;
}

export async function leerSalud(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * Se resuelve cuando no queda nadie conectado o cuando `forzado()` diga que sí.
 * @param {{ leer: () => Promise<any>, forzado: () => boolean, avisar: (n: number) => void, pausaMs?: number }} o
 */
export async function esperarSinGente({ leer, forzado, avisar, pausaMs = 3000 }) {
  let dicho = false;
  while (!forzado()) {
    const salud = await leer();
    if (!hayGente(salud)) return;
    if (!dicho) avisar(salud.humans);
    dicho = true;
    await new Promise((r) => setTimeout(r, pausaMs));
  }
}
