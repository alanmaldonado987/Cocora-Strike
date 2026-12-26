// client/js/player/weaponTraits.js
// Rasgos de las armas nuevas (modelos de Meshy, diciembre de 2026) que el cliente comparte entre módulos: qué arma del
// arsenal les presta el sonido, cuáles traen su óptica de fábrica y su respaldo procedural si el GLB no carga.
// Lógica pura (sin three.js).

/**
 * Arma del arsenal cuyo disparo grabado suena para cada arma nueva (audio.js playShot): la recortada y la de tambor
 * como la escopeta, las pistolas como la Makarov, la de ráfagas como el M4, la de infantería como el AK y la .50 como
 * la AWM.
 */
export const SHOT_SOUND_OF = Object.freeze({
  sawed_off: 'shotgun',
  burst_pistol: 'pistol',
  rapid_pistol: 'pistol',
  burst_rifle: 'assault_rifle',
  battle_rifle: 'rifle',
  drum_shotgun: 'shotgun',
  heavy_sniper: 'sniper'
});

/**
 * Piezas de recarga que suenan (audio.js playReload): la recortada se abre y se cierra como el tambor del revólver; la
 * de tambor y las demás, con el cargador de su arma de referencia.
 */
export const RELOAD_SOUND_OF = Object.freeze({
  sawed_off: 'revolver',
  burst_pistol: 'pistol',
  rapid_pistol: 'pistol',
  burst_rifle: 'assault_rifle',
  battle_rifle: 'rifle',
  drum_shotgun: 'smg',
  heavy_sniper: 'sniper'
});

/** Arma con la que suena un disparo (la propia si tiene muestras). @param {string} id */
export const shotSoundOf = (id) => SHOT_SOUND_OF[id] || id;
/** Arma con la que suena una recarga. @param {string | null} id */
export const reloadSoundOf = (id) => (id && RELOAD_SOUND_OF[id]) || id;

/**
 * Francotiradores con su telescópica de fábrica: se apunta por la máscara de la mira con sus niveles de zoom y no se
 * les monta otra óptica (la nocturna solo cambia la imagen).
 */
export const SCOPED_SNIPERS = new Set(['sniper', 'heavy_sniper']);

/** Armas cortas (postura de la pistola en primera persona, a medio brazo). */
export const HANDGUN_IDS = new Set(['pistol', 'revolver', 'sawed_off', 'burst_pistol', 'rapid_pistol']);

/** Arma procedural clásica (client/js/models/armasV1.js) que se ve si el GLB de un arma nueva no carga. */
export const CLASSIC_FALLBACK = Object.freeze({
  sawed_off: 'revolver',
  burst_pistol: 'pistol',
  rapid_pistol: 'pistol',
  burst_rifle: 'assault_rifle',
  battle_rifle: 'rifle',
  drum_shotgun: 'shotgun',
  heavy_sniper: 'sniper'
});
