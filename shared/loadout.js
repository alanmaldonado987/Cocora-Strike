// shared/loadout.js
// Equipo elegido en la sala: personaje (uniforme del Ejército). Todos aparecen con el machete.
// Lo usan el cliente (selector de la sala, avatar) y el servidor (validación y reparto al iniciar la partida).
// @ts-check

/**
 * Personajes (modelos en client/assets/models/characters). 'auto' = un uniforme del Ejército según el color del
 * jugador, como antes. El paisa y el guerrillero vienen de CocoraStrikeUnity (tools/build_character_variants.mjs).
 * Abelardo, Petro, Uribe, La garra, el Bollo de yuca, Neblina, el Cuñado, furina, el Vago, el Pibe, la Exploradora, la Ejecutiva, la Novia, la Operadora y el Comando son personajes hechos con Meshy a partir de una foto o un dibujo (tools/build_meshy_character.mjs); `bots: false` los deja
 * fuera del reparto de los bots, para que no salgan copias suyas en la partida.
 */
export const CHARACTER_OPTIONS = Object.freeze([
  Object.freeze({ id: 'auto', label: 'Automático', hint: 'Uniforme según tu color' }),
  Object.freeze({ id: 'base', label: 'Soldado regular', hint: 'Ejército' }),
  Object.freeze({ id: 'selva', label: 'Fuerzas de selva', hint: 'Ejército' }),
  Object.freeze({ id: 'oficial', label: 'Oficial', hint: 'Ejército' }),
  Object.freeze({ id: 'montana', label: 'Alta montaña', hint: 'Ejército' }),
  Object.freeze({ id: 'paisa', label: 'Campesino paisa', hint: 'Arriero del Quindío' }),
  Object.freeze({ id: 'guerrillero', label: 'Guerrillero', hint: 'Insurgente' }),
  Object.freeze({ id: 'Abelardo', label: 'Abelardo', hint: 'Saco cruzado azul', bots: false }),
  Object.freeze({ id: 'Petro', label: 'Petro', hint: 'Traje azul y gafas', bots: false }),
  Object.freeze({ id: 'Uribe', label: 'Uribe', hint: 'Traje gris y corbata', bots: false }),
  Object.freeze({ id: 'garra', label: 'La garra', hint: 'Flaco, gorra verde y camiseta fucsia', bots: false }),
  Object.freeze({ id: 'bollo', label: 'Bollo de yuca', hint: 'Uniforme de colegio a cuadros y morral', bots: false }),
  Object.freeze({ id: 'neblina', label: 'Neblina', hint: 'Operadora de trenza, chaleco táctico y rodilleras', bots: false }),
  Object.freeze({ id: 'cunado', label: 'Pablo Escobar', hint: 'Bigote, camisa blanca de manga corta y mocasines', bots: false }),
  Object.freeze({ id: 'maga', label: 'furina', hint: 'Sombrero de copa, frac azul y pelo plateado', bots: false }),
  Object.freeze({ id: 'drifter', label: 'El Vago', hint: 'Esqueleto con gorra, buzo y bermudas', bots: false }),
  Object.freeze({ id: 'pibe', label: 'El Pibe', hint: 'Melena rubia rizada y camiseta de la Selección', bots: false }),
  Object.freeze({ id: 'scout', label: 'La Exploradora', hint: 'Trenzas, camisa verde oliva y pantalón cargo', bots: false }),
  Object.freeze({ id: 'ejecutiva', label: 'Makima', hint: 'Pelo rojo trenzado, traje negro y corbata', bots: false }),
  Object.freeze({ id: 'novia', label: 'La Novia', hint: 'Velo y vestido blanco hasta el suelo', bots: false }),
  Object.freeze({ id: 'operadora', label: 'La Operadora', hint: 'Cola de caballo y uniforme táctico negro', bots: false }),
  Object.freeze({ id: 'juan', label: 'Trump', hint: 'Abrigo largo azul marino y corbata de rayas', bots: false }),
  Object.freeze({ id: 'andres', label: 'Milei', hint: 'Pelo ondulado, traje gris de tres piezas y corbata azul', bots: false }),
  Object.freeze({ id: 'eduard', label: 'Putin', hint: 'Pelo corto, traje azul oscuro y corbata oscura', bots: false }),
  Object.freeze({ id: 'comando', label: 'El Comando', hint: 'Chaqueta táctica oliva sobre traje de licra', bots: false })
]);

/**
 * Arma con la que se aparece: SIEMPRE el machete. En un battle royale todas las armas salen del botín del mapa
 * (antes se podía elegir una ligera en la sala; se quitó para que nadie empiece con ventaja).
 * Queda como lista de una sola opción para el retrato de la tarjeta de equipamiento.
 */
export const STARTING_WEAPON_OPTIONS = Object.freeze([
  Object.freeze({ id: 'fists', label: 'Machete', hint: 'Todas las armas se consiguen en el mapa' })
]);

/**
 * Paracaídas elegibles en la sala: los tres de tela y los cómicos, todos hechos por código
 * (client/js/player/parachuteBuilders.js; ids en PARACHUTE_CLOTH_STYLES y PARACHUTE_FUN_STYLES de
 * shared/map/openingStyles.js). 'auto' reparte uno de los 3 de tela según el color del jugador en la sala.
 */
export const PARACHUTE_OPTIONS = Object.freeze([
  Object.freeze({ id: 'auto', label: 'Automático', hint: 'Según tu color en la sala' }),
  Object.freeze({ id: 'parachute_military', label: 'Militar oliva', hint: 'Campana redonda del Ejército' }),
  Object.freeze({ id: 'parachute_tactical', label: 'Táctico comando', hint: 'Ala negra de inserción' }),
  Object.freeze({ id: 'parachute_airdrop', label: 'Suministro aéreo', hint: 'Campana de carga naranja y blanca' }),
  Object.freeze({ id: 'parachute_trash', label: 'Bolsas de basura', hint: 'Retazos de bolsa pegados con cinta' }),
  Object.freeze({ id: 'parachute_umbrella', label: 'Sombrilla', hint: 'Negra, de mango curvo: baja como una niñera' }),
  Object.freeze({ id: 'parachute_balloons', label: 'Globos', hint: 'Un racimo de colores' }),
  Object.freeze({ id: 'parachute_bicycle', label: 'Bicicleta voladora', hint: 'Con su canasta, rumbo a la luna' })
]);

export const DEFAULT_LOADOUT = Object.freeze({ character: 'auto', weapon: 'fists', parachute: 'auto' });

const CHARACTER_IDS = new Set(CHARACTER_OPTIONS.map((o) => o.id));
const PARACHUTE_IDS = new Set(PARACHUTE_OPTIONS.map((o) => o.id));

/**
 * Deja solo valores del catálogo (lo que no lo sea vuelve al valor por defecto).
 * @param {any} raw
 * @returns {{ character: string, weapon: string, parachute: string }}
 */
export function sanitizeLoadout(raw) {
  const character = raw && typeof raw.character === 'string' && CHARACTER_IDS.has(raw.character) ? raw.character : DEFAULT_LOADOUT.character;
  const parachute = raw && typeof raw.parachute === 'string' && PARACHUTE_IDS.has(raw.parachute) ? raw.parachute : DEFAULT_LOADOUT.parachute;
  // El arma ya no se elige: lo que venga (p. ej. un perfil guardado de antes) vuelve al machete
  return { character, weapon: DEFAULT_LOADOUT.weapon, parachute };
}

/** Personaje al azar para los bots (sin 'auto' ni los personajes solo para humanos). */
export function randomCharacter(rng = Math.random) {
  const pool = CHARACTER_OPTIONS.filter((o) => o.id !== 'auto' && !('bots' in o && o.bots === false));
  return pool[Math.floor(rng() * pool.length) % pool.length].id;
}

/** Paracaídas al azar para los bots (sin 'auto'). */
export function randomParachute(rng = Math.random) {
  const pool = PARACHUTE_OPTIONS.filter((o) => o.id !== 'auto');
  return pool[Math.floor(rng() * pool.length) % pool.length].id;
}
