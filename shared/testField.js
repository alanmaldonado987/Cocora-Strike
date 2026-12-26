// shared/testField.js
// Campo de pruebas: comandos que acepta el servidor (C2S.TEST_FIELD_CMD) y sus palabras, compartidos por la consola
// del cliente (client/js/ui/consoleCommands.js), el saneado del servidor (rust/cocora-server/src/limpieza.rs) y quien los ejecuta
// (rust/cocora-sala/src/campo.rs). El mapa y sus zonas están en shared/map/flatMap.js.
// @ts-check

/** Comandos del servidor (lo que viaja en `cmd`). */
export const TEST_FIELD_COMMANDS = Object.freeze([
  'vehiculo',
  'bot',
  'dificultad',
  'animal',
  'botin',
  'caja',
  'airdrop',
  'explosion',
  'munecos',
  'dios',
  'vida',
  'dar',
  'tp',
  'tormenta',
  'quitar',
  'reiniciar'
]);

/** Lo que se puede dar con `dar`. */
export const TEST_FIELD_GIVE = Object.freeze(['chaleco', 'escudo', 'atlas', 'halcon', 'curas', 'todo']);
/** Lo que se puede retirar con `quitar`. */
export const TEST_FIELD_CLEAR = Object.freeze(['vehiculos', 'bots', 'fauna', 'botin', 'explosivos', 'todo']);
/** Bots del campo como mucho (además de los muñecos de tiro). */
export const TEST_FIELD_MAX_BOTS = 16;
/** Distancia máxima (m) del jugador a la que se puede hacer aparecer algo. */
export const TEST_FIELD_MAX_REACH = 200;
/** Segundos hasta reaparecer en la base tras caer. */
export const TEST_FIELD_RESPAWN_MS = 3000;
/** Palabras sueltas de un argumento: minúsculas, números, guion, guion bajo, dos puntos y punto. */
export const TEST_FIELD_ARG_RE = /^[a-z0-9_:.-]{1,40}$/;

const LIMIT_XZ = 400; // fuera del mundo (±320 m) con margen: lo demás se recorta en el servidor

/**
 * Saneado de C2S.TEST_FIELD_CMD: { cmd conocido, args: hasta 4 palabras (TEST_FIELD_ARG_RE), at?: punto finito }.
 * null si no vale.
 * @param {any} p
 * @returns {{ cmd: string, args: string[], at?: { x: number, y: number, z: number } } | null}
 */
export function sanitizeTestFieldCmd(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  if (typeof p.cmd !== 'string' || !TEST_FIELD_COMMANDS.includes(p.cmd)) return null;
  const raw = Array.isArray(p.args) ? p.args : [];
  if (raw.length > 4) return null;
  const args = [];
  for (const a of raw) {
    const s = typeof a === 'number' && Number.isFinite(a) ? String(a) : typeof a === 'string' ? a.toLowerCase() : null;
    if (s === null || !TEST_FIELD_ARG_RE.test(s)) return null;
    args.push(s);
  }
  /** @type {{ cmd: string, args: string[], at?: { x: number, y: number, z: number } }} */
  const out = { cmd: p.cmd, args };
  if (p.at !== undefined && p.at !== null) {
    const { x, y, z } = p.at;
    const ok = [x, y, z].every((v) => typeof v === 'number' && Number.isFinite(v)) && Math.abs(x) <= LIMIT_XZ && Math.abs(z) <= LIMIT_XZ && Math.abs(y) <= 1000;
    if (!ok) return null;
    out.at = { x, y, z };
  }
  return out;
}
