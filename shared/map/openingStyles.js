// @ts-check
// shared/map/openingStyles.js
// Catálogo determinista de variantes GLB para ventanas, puertas y paracaídas ("Elementos 3D/"),
// compartido entre servidor y cliente para garantizar sincronización exacta en partidas LAN.

export const WINDOW_GLB_STYLES = Object.freeze([
  'win_arched_stone',
  'win_arched_mirror',
  'win_blue_shutter',
  'win_double_casement',
  'win_open_shutter',
  'win_timber_shutter',
  'win_white_frame',
  'win_colonial_grid',
  'win_curtains',
  'win_warehouse',
  'win_classic'
]);

export const DOOR_GLB_STYLES = Object.freeze([
  'door_arched_brick',
  'door_wrought_iron',
  'door_floral_balcony',
  'door_wood_panel',
  'door_ornate_colonial',
  'door_rustic_iron'
]);

/**
 * Paracaídas de tela (militar, táctico y de carga): los que reparte «Automático» y llevan los paquetes aéreos. Como
 * todos los paracaídas, están hechos por código (client/js/player/parachuteBuilders.js).
 */
export const PARACHUTE_CLOTH_STYLES = Object.freeze([
  'parachute_military',
  'parachute_tactical',
  'parachute_airdrop'
]);

/**
 * Paracaídas cómicos (client/js/player/parachuteBuilders.js). Solo salen si se eligen en la sala (o le tocan a un
 * bot): el reparto automático y los paquetes aéreos siguen con los de tela.
 */
export const PARACHUTE_FUN_STYLES = Object.freeze([
  'parachute_trash',
  'parachute_umbrella',
  'parachute_balloons',
  'parachute_bicycle'
]);
