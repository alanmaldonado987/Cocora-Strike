// tools/replay/mapHash.mjs
// Huella de un mapa recién generado, la misma que calcula Rust: con ella replayWithRust.mjs y la bitácora (simLog.mjs)
// comprueban que los dos juegan en el mismo mapa.

import { generateMap } from '../../shared/map/mapRegistry.js';
import { consultasEscenario, seccionesEscenario } from '../rust/huellaEscenarios.mjs';
import { consultasUnido, seccionesUnido } from '../rust/huellaMalecon.mjs';
import { consultasMapa, hashMapa, huellaPorSeccion, seccionesMapa, shaLineas } from '../rust/huellaValle.mjs';

/** Por mapa jugable en Rust: su huella en JS (tools/rust) y la función del WASM que da la misma. */
export const MAP_HASHES = Object.freeze({
  cocora: { sections: seccionesMapa, queries: consultasMapa, rust: (wasm, seed) => wasm.valle_huella_mapa(seed) },
  malecon_rio: { sections: seccionesUnido, queries: consultasUnido, rust: (wasm, seed) => wasm.malecon_sector_huella(seed, 'malecon_rio') },
  pueblo_atomico: { sections: seccionesEscenario, queries: consultasEscenario, rust: (wasm, seed) => wasm.escenario_huella_mapa(seed, 'pueblo_atomico') },
  carguero: { sections: seccionesEscenario, queries: consultasEscenario, rust: (wasm, seed) => wasm.escenario_huella_mapa(seed, 'carguero') }
});

/**
 * Sha del mapa recién generado, igual al campo `mapa` de las huellas de Rust. No vale el mapa de la partida: ya tiene
 * puertas abiertas y cosas rotas.
 * @param {string} mapId
 * @param {number} seed
 * @returns {string}
 */
export function mapHash(mapId, seed) {
  const hashes = MAP_HASHES[mapId];
  if (!hashes) throw new Error(`el mapa ${mapId} no se juega en Rust`);
  const map = generateMap(seed, mapId);
  // (las secciones antes que las consultas: el reloj de atracciones mueve colisionadores)
  const shas = huellaPorSeccion(hashes.sections(map));
  return hashMapa({ ...shas, consultas: shaLineas(hashes.queries(map)) });
}
