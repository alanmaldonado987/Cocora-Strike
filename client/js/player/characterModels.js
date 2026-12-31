// client/js/player/characterModels.js
// Modelo de cada personaje del selector de la sala (shared/loadout.js) y cuál le toca a un jugador: lo usan el cuerpo en
// tercera persona (soldierAvatar.js), la ropa de los brazos de primera persona (fpArmsOutfit.js) y la herramienta que
// mide esa ropa (tools/build_fp_outfits.mjs). Sin dependencias (también corre en Node).

/** Soldado base ('base', y el respaldo si una variante no carga). Rutas relativas a client/assets/models/. */
export const BASE_CHARACTER_FILE = 'characters/soldier.glb';

/**
 * Cuerpos alternativos (mismo esqueleto que el soldado base), en este orden: el índice es el de las variantes cargadas
 * en soldierAvatar.js. Los AUTO_VARIANT_COUNT primeros son los uniformes del Ejército que reparte 'auto'.
 */
export const CHARACTER_VARIANTS = Object.freeze([
  // Uniformes del Ejército (Meshy, mismo esqueleto de 24 huesos que soldier.glb)
  Object.freeze({ id: 'selva', file: 'characters/soldier_selva.glb' }),
  Object.freeze({ id: 'oficial', file: 'characters/soldier_oficial.glb' }),
  Object.freeze({ id: 'montana', file: 'characters/soldier_montana.glb' }),
  // Personajes de CocoraStrikeUnity con el esqueleto del soldado (tools/build_character_variants.mjs)
  Object.freeze({ id: 'paisa', file: 'characters/character_paisa.glb' }),
  Object.freeze({ id: 'guerrillero', file: 'characters/character_guerrillero.glb' }),
  // Personajes hechos con Meshy a partir de una foto (tools/build_meshy_character.mjs)
  Object.freeze({ id: 'Abelardo', file: 'characters/character_alan.glb' }),
  Object.freeze({ id: 'Petro', file: 'characters/character_daniel.glb' }),
  Object.freeze({ id: 'Uribe', file: 'characters/character_luis.glb' }),
  Object.freeze({ id: 'garra', file: 'characters/character_garra.glb' }),
  Object.freeze({ id: 'bollo', file: 'characters/character_bollo.glb' }),
  // Neblina (Aiko Restrepo): hecha con Meshy desde una imagen de referencia (plan 2026-12-04-personaje-neblina)
  Object.freeze({ id: 'neblina', file: 'characters/character_neblina.glb' }),
  // El cuñado: hecho con Meshy desde una foto (camisa blanca de manga corta, bigote)
  Object.freeze({ id: 'cunado', file: 'characters/character_cunado.glb' }),
  // furina: hecha con Meshy desde una imagen generada (sombrero de copa, frac azul)
  Object.freeze({ id: 'maga', file: 'characters/character_maga.glb' }),
  // El Vago: modelo texturizado de Meshy (Deadbeat Drifter), reducido a 25k triángulos y con rigging de Meshy
  Object.freeze({ id: 'drifter', file: 'characters/character_drifter.glb' }),
  // El Pibe: modelo texturizado de Meshy, reducido a 25k triángulos y con rigging de Meshy (como El Vago)
  Object.freeze({ id: 'pibe', file: 'characters/character_pibe.glb' }),
  // Exploradora: trenzas, camisa verde oliva y pantalón cargo: modelo de Meshy reducido a 25k triángulos, rigging de Meshy
  Object.freeze({ id: 'scout', file: 'characters/character_scout.glb' }),
  // Ejecutiva: pelo rojo trenzado, traje negro, camisa blanca y corbata: modelo de Meshy reducido a 25k triángulos, rigging de Meshy
  Object.freeze({ id: 'ejecutiva', file: 'characters/character_ejecutiva.glb' }),
  // Novia: velo y vestido blanco largo con mangas anchas: modelo de Meshy reducido a 25k triángulos, rigging de Meshy
  Object.freeze({ id: 'novia', file: 'characters/character_novia.glb' }),
  // Operadora: cola de caballo, uniforme táctico negro con chaleco y fundas: modelo de Meshy reducido a 25k triángulos, rigging de Meshy
  Object.freeze({ id: 'operadora', file: 'characters/character_operadora.glb' }),
  // Juan: abrigo largo azul marino, camisa blanca y corbata de rayas: modelo de Meshy reducido a 25k triángulos, rigging de Meshy
  Object.freeze({ id: 'juan', file: 'characters/character_juan.glb' }),
  // Andrés: pelo ondulado, traje gris de tres piezas, camisa blanca y corbata azul: modelo de Meshy reducido a 25k triángulos, rigging de Meshy
  Object.freeze({ id: 'andres', file: 'characters/character_andres.glb' }),
  // Eduard: pelo corto, traje azul oscuro, camisa blanca y corbata oscura: modelo de Meshy reducido a 25k triángulos, rigging de Meshy
  Object.freeze({ id: 'eduard', file: 'characters/character_eduard.glb' }),
  // El Comando: la plantilla de personaje modular (docs/PLANTILLA_PERSONAJE_BASE.md): cuerpo con licra y chaqueta táctica
  // oliva como malla aparte, con huesos de torsión en los brazos (twistBones.js)
  Object.freeze({ id: 'comando', file: 'characters/character_comando.glb' })
]);

/** Con 'auto' solo se reparten los uniformes del Ejército (como antes de existir el selector). */
export const AUTO_VARIANT_COUNT = 3;

/**
 * Cuerpos de los zombis del Modo Zombie (shared/zombieMode.js, `characters`): no salen en el selector de la sala ni se
 * precargan; se cargan cuando aparece el primero. Hechos con Meshy como los demás (docs/PERSONAJES_3D.md).
 */
export const ZOMBIE_BODY_VARIANTS = Object.freeze([
  Object.freeze({ id: 'zombi1', file: 'characters/character_zombi1.glb' }), // hombre
  Object.freeze({ id: 'zombi2', file: 'characters/character_zombi2.glb' }), // mujer
  Object.freeze({ id: 'zombi3', file: 'characters/character_zombi3.glb' }), // viejo
  Object.freeze({ id: 'zombi4', file: 'characters/character_zombi4.glb' }), // vieja
  Object.freeze({ id: 'zombi5', file: 'characters/character_zombi5.glb' }), // gordo
  Object.freeze({ id: 'zombi6', file: 'characters/character_zombi6.glb' }), // flaco
  Object.freeze({ id: 'zombi7', file: 'characters/character_zombi7.glb' }), // deforme
  // Modelos de la comunidad de Meshy, reducidos a 25k triángulos, con rigging de Meshy y sin dedos
  // (tools/build_meshy_character.mjs --sin-dedos). Los de cuatro patas no van aquí: ZOMBIE_BEASTS (shared/zombieMode.js)
  Object.freeze({ id: 'zombi_ejecutivo', file: 'characters/character_zombi_ejecutivo.glb' }), // de traje y corbata
  Object.freeze({ id: 'zombi_terror', file: 'characters/character_zombi_terror.glb' }), // espectro de garras largas
  Object.freeze({ id: 'zombi_enfermera', file: 'characters/character_zombi_enfermera.glb' }),
  Object.freeze({ id: 'zombi_errante', file: 'characters/character_zombi_errante.glb' }), // de chaqueta negra
  Object.freeze({ id: 'zombi_fauces', file: 'characters/character_zombi_fauces.glb' }), // masa de ojos y bocas
  Object.freeze({ id: 'zombi_espectro', file: 'characters/character_zombi_espectro.glb' }), // encapuchado con cadenas
  Object.freeze({ id: 'zombi_segador', file: 'characters/character_zombi_segador.glb' }), // brazo de hoz
  Object.freeze({ id: 'zombi_doctor', file: 'characters/character_zombi_doctor.glb' }), // bata blanca
  Object.freeze({ id: 'zombi_caminante', file: 'characters/character_zombi_caminante.glb' }), // de jean y camiseta
  Object.freeze({ id: 'zombi_desposada', file: 'characters/character_zombi_desposada.glb' }), // novia de velo
  Object.freeze({ id: 'zombi_policia', file: 'characters/character_zombi_policia.glb' }), // encorvado, de uniforme
  Object.freeze({ id: 'zombi_hongo', file: 'characters/character_zombi_hongo.glb' }), // cubierto de hongos
  Object.freeze({ id: 'zombi_primero', file: 'characters/character_zombi_primero.glb' }) // harapiento, encorvado
]);

/** Todos los cuerpos que se pueden cargar: los de la sala y, detrás, los zombis (el orden es el índice de carga). */
export const ALL_BODY_VARIANTS = Object.freeze([...CHARACTER_VARIANTS, ...ZOMBIE_BODY_VARIANTS]);

/** id -> índice en ALL_BODY_VARIANTS */
export const CHARACTER_VARIANT_INDEX = Object.freeze(Object.fromEntries(ALL_BODY_VARIANTS.map((v, i) => [v.id, i])));

/** Modelo de un personaje (relativo a client/assets/models/), o null si no es uno del selector ('auto'). */
export function characterFile(id) {
  if (id === 'base') return BASE_CHARACTER_FILE;
  const i = CHARACTER_VARIANT_INDEX[id];
  return i === undefined ? null : ALL_BODY_VARIANTS[i].file;
}

/**
 * Personaje cuyo cuerpo lleva un jugador: el elegido, o con 'auto' (o uno desconocido) uno de los uniformes del Ejército
 * fijo por su color (mismo índice = mismo uniforme en todos los clientes). `loaded[i]` = la variante i cargó: la que no,
 * cae al soldado base y 'auto' reparte entre las que sí (sin dar = todas cargadas).
 * @param {string} character id de shared/loadout.js
 * @param {number} colorIdx color del jugador en la sala
 * @param {ArrayLike<boolean> | null} [loaded]
 * @returns {string} id de un personaje ('base' o una variante)
 */
export function resolveCharacterId(character, colorIdx = 0, loaded = null) {
  const ok = (i) => (loaded ? Boolean(loaded[i]) : true);
  if (character === 'base') return 'base';
  const chosen = CHARACTER_VARIANT_INDEX[character];
  if (chosen !== undefined) return ok(chosen) ? character : 'base';
  const available = [];
  for (let i = 0; i < AUTO_VARIANT_COUNT; i++) if (ok(i)) available.push(CHARACTER_VARIANTS[i].id);
  if (available.length === 0) return 'base';
  return available[Math.abs(Math.trunc(Number(colorIdx) || 0)) % available.length];
}
