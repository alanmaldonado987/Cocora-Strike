// shared/loadout.js
// Equipo elegido en la sala: personaje (uniforme del Ejército) y arma con la que se aparece en el mapa.
// Lo usan el cliente (selector de la sala, avatar) y el servidor (validación y reparto al iniciar la partida).
// @ts-check

/**
 * Personajes (modelos en client/assets/models/characters). 'auto' = un uniforme del Ejército según el color del
 * jugador, como antes. El paisa y el guerrillero vienen de CocoraStrikeUnity (tools/build_character_variants.mjs).
 */
export const CHARACTER_OPTIONS = Object.freeze([
  Object.freeze({ id: 'auto', label: 'Automático', hint: 'Uniforme según tu color' }),
  Object.freeze({ id: 'base', label: 'Soldado regular', hint: 'Ejército' }),
  Object.freeze({ id: 'selva', label: 'Fuerzas de selva', hint: 'Ejército' }),
  Object.freeze({ id: 'oficial', label: 'Oficial', hint: 'Ejército' }),
  Object.freeze({ id: 'montana', label: 'Alta montaña', hint: 'Ejército' }),
  Object.freeze({ id: 'paisa', label: 'Campesino paisa', hint: 'Arriero del Quindío' }),
  Object.freeze({ id: 'guerrillero', label: 'Guerrillero', hint: 'Insurgente' })
]);

/**
 * Armas con las que se puede empezar. Solo armas ligeras: los rifles, el francotirador, las pesadas y los
 * explosivos siguen saliendo del botín (si no, el battle royale perdería su búsqueda inicial).
 */
export const STARTING_WEAPON_OPTIONS = Object.freeze([
  Object.freeze({ id: 'fists', label: 'Machete', hint: 'Sin arma de fuego' }),
  Object.freeze({ id: 'pistol', label: 'Pistola', hint: 'Ligera' }),
  Object.freeze({ id: 'revolver', label: 'Revólver', hint: 'Seis tiros' }),
  Object.freeze({ id: 'smg', label: 'Subfusil', hint: 'Ráfaga corta' }),
  Object.freeze({ id: 'shotgun', label: 'Escopeta', hint: 'Corta distancia' })
]);

export const DEFAULT_LOADOUT = Object.freeze({ character: 'auto', weapon: 'fists' });

const CHARACTER_IDS = new Set(CHARACTER_OPTIONS.map((o) => o.id));
const WEAPON_IDS = new Set(STARTING_WEAPON_OPTIONS.map((o) => o.id));

/**
 * Deja solo valores del catálogo (lo que no lo sea vuelve al valor por defecto).
 * @param {any} raw
 * @returns {{ character: string, weapon: string }}
 */
export function sanitizeLoadout(raw) {
  const character = raw && typeof raw.character === 'string' && CHARACTER_IDS.has(raw.character) ? raw.character : DEFAULT_LOADOUT.character;
  const weapon = raw && typeof raw.weapon === 'string' && WEAPON_IDS.has(raw.weapon) ? raw.weapon : DEFAULT_LOADOUT.weapon;
  return { character, weapon };
}

/** Personaje al azar para los bots (sin 'auto'). */
export function randomCharacter(rng = Math.random) {
  const pool = CHARACTER_OPTIONS.filter((o) => o.id !== 'auto');
  return pool[Math.floor(rng() * pool.length) % pool.length].id;
}
