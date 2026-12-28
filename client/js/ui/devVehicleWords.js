// client/js/ui/devVehicleWords.js
// Palabras de la consola para la partida de Práctica (ui/consoleCommands.js, comandos «vehiculo» e «ir»): qué vehículo
// es «carro spark» o «moto gixxer», si se pide subirse de una vez («subir») y los lugares del Gran Malecón para «ir».
//
//   helicoptero | heli        → helicóptero
//   carro | auto [tipo]       → carro (taxi por defecto; tipos: taxi, spark, tesla, swift, hummer)
//   moto [tipo]               → moto (tipos: akt, gixxer, gsxr, boxer)
//   bici                      → bicicleta

/** Palabra del comando → tipo de vehículo (shared/vehicles.js) */
const VEHICLE_WORDS = Object.freeze({
  helicoptero: 'helicopter',
  helicóptero: 'helicopter',
  heli: 'helicopter',
  helicopter: 'helicopter',
  carro: 'taxi_co',
  auto: 'taxi_co',
  taxi: 'taxi_co',
  spark: 'spark_gt',
  tesla: 'tesla_m3',
  swift: 'suzuki_swift',
  hummer: 'hummer',
  camioneta: 'hummer',
  moto: 'moto',
  akt: 'akt_nkd',
  gixxer: 'suzuki_gixxer',
  gsxr: 'suzuki_gsxr',
  boxer: 'bajaj_boxer',
  bici: 'bicycle',
  bicicleta: 'bicycle'
});

/**
 * Traduce lo escrito a un tipo de vehículo (o null). «carro spark» y «spark» dan lo mismo.
 * @param {string} text
 * @returns {string | null}
 */
export function parseDevCommand(text) {
  const words = String(text || '').trim().toLowerCase().split(/\s+/).filter((w) => w && !RIDE_WORDS.has(w));
  if (!words.length) return null;
  if (words[0] === 'spawn' || words[0] === 'aparecer') words.shift();
  const [first, second] = words;
  if (second && VEHICLE_WORDS[second] && (first === 'carro' || first === 'auto' || first === 'moto')) return VEHICLE_WORDS[second];
  return VEHICLE_WORDS[first] || null;
}

/**
 * Lugares del Gran Malecón para «ir …» (corredor unido: cx a lo largo del malecón, cz del río hacia la ciudad).
 * También «ir <cx> <cz>».
 */
export const DEV_PLACES = Object.freeze({
  central: [-560, 4],
  norte: [-250, 4],
  plaza: [60, 30],
  sur: [300, 4],
  campina: [427, -20],
  'campiña': [427, -20],
  batiente: [649, -20],
  levadizo: [649, -20],
  aleta: [736, 0],
  fin: [800, 4]
});
/**
 * «ir central», «ir 100 -20» → [x, z] del mundo, o null.
 * @param {string} text
 */
export function parseTeleport(text) {
  const w = String(text || '').trim().toLowerCase().split(/\s+/);
  if (w[0] !== 'ir' && w[0] !== 'tp') return null;
  let c = DEV_PLACES[w[1]];
  if (!c && w.length >= 3 && Number.isFinite(Number(w[1])) && Number.isFinite(Number(w[2]))) c = [Number(w[1]), Number(w[2])];
  if (!c) return null;
  return [(c[0] - c[1]) * Math.SQRT1_2, (c[0] + c[1]) * Math.SQRT1_2];
}

/**
 * «dron», «dron halcon», «dron atlas» → tipo de dron (shared/drones.js), o null.
 * @param {string} text
 */
export function parseDroneCommand(text) {
  const w = String(text || '').trim().toLowerCase().split(/\s+/);
  if (w[0] !== 'dron' && w[0] !== 'drone') return null;
  if (!w[1] || w[1] === 'halcon' || w[1] === 'halcón') return 'halcon';
  if (w[1] === 'atlas') return 'atlas';
  return null;
}

/** Palabras que piden subirse de una vez al vehículo que aparece («moto akt subir»). */
const RIDE_WORDS = new Set(['subir', 'montar', 'subirme', 'montarme']);
/** ¿El comando pide subirse de una vez? */
export function wantsRide(text) {
  return String(text || '').toLowerCase().split(/\s+/).some((w) => RIDE_WORDS.has(w));
}
