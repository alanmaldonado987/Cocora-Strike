// client/js/ui/resurgenceText.js
// Textos y cuentas del modo Resurgimiento en la interfaz (marcador, reloj, aviso de borde). Sin dependencias del
// navegador: también lo usan las pruebas.

import { isScenarioMapId, MAP_CATALOG } from '../../../shared/maps.js';

const LABELS = { A: 'Amarillo', B: 'Azul' };

/** Cuenta regresiva m:ss de los milisegundos que quedan (redondeo hacia arriba; nunca negativo): reloj de Equipos y Resurgimiento. */
export function formatCountdown(msLeft) {
  const secs = Math.max(0, Math.ceil(msLeft / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

/**
 * Cómo va la partida para tu escuadra (o el marcador a secas si no tienes escuadra).
 * @param {{ A: number, B: number }} score
 * @param {'A'|'B'|null} myTeam
 */
export function resurgenceBanner(score, myTeam) {
  if (myTeam !== 'A' && myTeam !== 'B') return `${LABELS.A} ${score.A} – ${score.B} ${LABELS.B}`;
  const mine = score[myTeam];
  const theirs = score[myTeam === 'A' ? 'B' : 'A'];
  if (mine === theirs) return `Empate ${mine} – ${theirs}`;
  return `${mine > theirs ? 'Vas ganando' : 'Vas perdiendo'} ${mine} – ${theirs}`;
}

/** Metros hasta el borde más cercano del área jugable (Infinity sin área). */
export function boundsDistance(bounds, x, z) {
  if (!bounds) return Infinity;
  return Math.min(x - bounds.minX, bounds.maxX - x, z - bounds.minZ, bounds.maxZ - z);
}

/**
 * Distancia al borde para el aviso «te sales del área»: Infinity (sin aviso) donde no hay área o el borde es una
 * baranda que no se puede saltar (map.boundsWarning === false: el barco).
 */
export function boundsWarningDistance(map, x, z) {
  if (!map || map.boundsWarning === false) return Infinity;
  return boundsDistance(map.playBounds, x, z);
}

/** Ficha de cada escenario del modo Resurgimiento para el selector de mapa de la sala. */
export const RESURGENCE_MAP_INFO = Object.freeze({
  pueblo_atomico: {
    label: 'Pueblo atómico',
    short: 'PUEBLO',
    blurb: 'Pueblo en el desierto: 18 casas, dos calles y patios · 160 × 160 m',
    thumb: '/assets/ui/maps/pueblo_atomico.jpg'
  },
  carguero: {
    label: 'Carguero',
    short: 'BARCO',
    blurb: 'Portacontenedores en altamar: pasillos entre pilas de contenedores · 32 × 140 m',
    thumb: '/assets/ui/maps/carguero.jpg'
  },
  castillo_san_felipe: {
    label: 'Castillo San Felipe',
    short: 'CASTILLO',
    blurb: 'Fortaleza de Cartagena: murallas, baterías y rampas entre plataformas · 230 × 340 m',
    thumb: '/assets/ui/maps/castillo_san_felipe.jpg'
  }
});

/**
 * Tarjetas del selector de mapa: una por escenario, marcada la elegida; solo el anfitrión (canPick) puede cambiarla.
 * @param {string[]} ids
 * @param {string} selected
 * @param {boolean} canPick
 */
export function resurgenceMapCards(ids, selected, canPick) {
  return ids.map((id) => {
    const info = RESURGENCE_MAP_INFO[id] || { label: id, blurb: '', thumb: '' };
    return { id, ...info, selected: id === selected, disabled: !canPick };
  });
}

/** Nombre completo del mapa para la pantalla de carga ('' si no se conoce). */
export function mapFullName(mapId) {
  return RESURGENCE_MAP_INFO[mapId]?.label || MAP_CATALOG[mapId]?.name || '';
}

/** Rótulo corto del mapa bajo el minimapa redondo (como COCORA en el valle). */
export function mapDisplayName(mapId) {
  if (!isScenarioMapId(mapId)) return MAP_CATALOG[mapId]?.shortName || 'COCORA';
  const info = RESURGENCE_MAP_INFO[mapId];
  return (info?.short || info?.label || mapId).toUpperCase();
}
