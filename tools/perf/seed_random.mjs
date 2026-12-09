// tools/perf/seed_random.mjs
// Precarga del servidor para medir (game_perf.mjs con GAME_PERF_SEED): Math.random con semilla fija, así cada ejecución
// arranca con el mismo mapa, el mismo botín y los mismos muñecos (antes y después de un cambio se mide lo mismo).
// Uso: node --import ./tools/perf/seed_random.mjs server/index.js  (con GAME_PERF_SEED=<número> en el entorno)
const seed = Number(process.env.GAME_PERF_SEED);
if (Number.isFinite(seed)) {
  let s = seed >>> 0 || 1;
  // mulberry32
  Math.random = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
