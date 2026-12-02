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

export const PARACHUTE_GLB_STYLES = Object.freeze([
  'parachute_military',
  'parachute_tactical',
  'parachute_airdrop'
]);

/** Tipologías arquitectónicas tradicionales del Valle de Cocora / Salento (Quindío). */
export const SALENTO_HOUSE_TYPOLOGIES = Object.freeze([
  'clasica_salento',
  'esquinera_balcon_L',
  'porche_zocalo_alto',
  'altillo_dos_aguas',
  'fonda_esquina'
]);

const KIND_WINDOW_POOLS = Object.freeze({
  church: ['win_arched_stone', 'win_arched_mirror', 'win_colonial_grid'],
  warehouse: ['win_warehouse', 'win_arched_stone', 'win_timber_shutter'],
  outpost: ['win_arched_stone', 'win_warehouse', 'win_double_casement'],
  lumber: ['win_timber_shutter', 'win_double_casement', 'win_open_shutter'],
  school: ['win_colonial_grid', 'win_white_frame', 'win_open_shutter', 'win_classic'],
  hotel: ['win_curtains', 'win_arched_mirror', 'win_blue_shutter', 'win_colonial_grid'],
  restaurant: ['win_open_shutter', 'win_blue_shutter', 'win_curtains', 'win_colonial_grid'],
  cafe: ['win_blue_shutter', 'win_open_shutter', 'win_curtains', 'win_white_frame'],
  shop: ['win_timber_shutter', 'win_open_shutter', 'win_double_casement', 'win_classic'],
  finca: ['win_blue_shutter', 'win_open_shutter', 'win_timber_shutter', 'win_curtains'],
  house: [
    'win_blue_shutter',
    'win_open_shutter',
    'win_timber_shutter',
    'win_white_frame',
    'win_curtains',
    'win_double_casement',
    'win_classic',
    'win_colonial_grid'
  ]
});

const KIND_DOOR_POOLS = Object.freeze({
  church: ['door_ornate_colonial', 'door_arched_brick'],
  hotel: ['door_ornate_colonial', 'door_floral_balcony'],
  warehouse: ['door_rustic_iron', 'door_wrought_iron'],
  outpost: ['door_rustic_iron', 'door_arched_brick'],
  lumber: ['door_wood_panel', 'door_rustic_iron'],
  school: ['door_wood_panel', 'door_arched_brick', 'door_ornate_colonial'],
  restaurant: ['door_floral_balcony', 'door_ornate_colonial', 'door_arched_brick'],
  cafe: ['door_floral_balcony', 'door_wood_panel', 'door_ornate_colonial'],
  shop: ['door_arched_brick', 'door_wood_panel', 'door_wrought_iron'],
  finca: ['door_ornate_colonial', 'door_wood_panel', 'door_floral_balcony'],
  house: [
    'door_wood_panel',
    'door_floral_balcony',
    'door_ornate_colonial',
    'door_arched_brick',
    'door_wrought_iron',
    'door_rustic_iron'
  ]
});

/**
 * Selecciona de forma determinista el estilo principal y secundario de ventana para un edificio.
 * @param {string} kind
 * @param {() => number} rng
 */
export function pickBuildingWindowStyles(kind, rng) {
  const pool = KIND_WINDOW_POOLS[kind] || KIND_WINDOW_POOLS.house;
  const primary = pool[Math.floor(rng() * pool.length) % pool.length];
  const secondary = WINDOW_GLB_STYLES[Math.floor(rng() * WINDOW_GLB_STYLES.length) % WINDOW_GLB_STYLES.length];
  return { primary, secondary };
}

/**
 * Selecciona de forma determinista los estilos de puerta exterior y de balcón para un edificio.
 * @param {string} kind
 * @param {() => number} rng
 */
export function pickBuildingDoorStyles(kind, rng) {
  const pool = KIND_DOOR_POOLS[kind] || KIND_DOOR_POOLS.house;
  const ground = pool[Math.floor(rng() * pool.length) % pool.length];
  const balconyPool = ['door_floral_balcony', 'door_wood_panel', 'door_ornate_colonial', 'door_wrought_iron'];
  const balcony = balconyPool[Math.floor(rng() * balconyPool.length) % balconyPool.length];
  return { ground, balcony };
}

/**
 * Selecciona determinísticamente la tipología arquitectónica de Salento compatible con la volumetría del edificio.
 * @param {{ kind: string, floors: number, hasBalcony: boolean, hasAzotea: boolean, hasTower: boolean, typology?: string }} spec
 * @param {() => number} rng
 */
export function pickBuildingTypology(spec, rng) {
  if (spec.typology) return spec.typology;
  if (spec.kind === 'church' || spec.kind === 'mirador' || spec.kind === 'warehouse' || spec.kind === 'outpost') {
    return 'clasica_salento';
  }
  const candidates = ['clasica_salento'];
  if (spec.floors === 2 && spec.hasBalcony && !spec.hasAzotea && !spec.hasTower) {
    candidates.push('esquinera_balcon_L');
  }
  if (!spec.hasTower) {
    candidates.push('porche_zocalo_alto');
  }
  if (!spec.hasAzotea && !spec.hasTower) {
    candidates.push('altillo_dos_aguas');
  }
  if (spec.kind === 'cafe' || spec.kind === 'restaurant' || spec.kind === 'shop' || spec.kind === 'house') {
    candidates.push('fonda_esquina');
  }
  return candidates[Math.floor(rng() * candidates.length) % candidates.length];
}

