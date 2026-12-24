// tools/replay/stepSpyLoader.mjs
// Gancho de módulos para Node: cuando server/room/playerActions.js importa shared/mapData.js, recibe stepSpy.mjs, que es lo
// mismo con un stepPlayer que se puede observar. Así tools/replay/replayWithRust.mjs ve cada paso sin tocar server/.
//
// Solo sirve si se registra (`register`) antes de importar server/: un módulo ya cargado se queda con el stepPlayer de
// siempre y no se observa ningún paso.

const SPY_URL = new URL('./stepSpy.mjs', import.meta.url).href;
const ORIGINAL = '/shared/mapData.js';
const IMPORTER = '/server/room/playerActions.js';

export async function resolve(specifier, context, next) {
  const resolved = await next(specifier, context);
  if (resolved.url.endsWith(ORIGINAL) && context.parentURL?.endsWith(IMPORTER)) return { ...resolved, url: SPY_URL };
  return resolved;
}
