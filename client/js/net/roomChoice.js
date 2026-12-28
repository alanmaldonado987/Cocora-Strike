// client/js/net/roomChoice.js
// En qué sala del servidor juega este navegador (server/rooms.js). Va en la dirección: `?sala=3`; sin eso, la sala 1.
// Cambiar de sala es cargar la página con otro número: cada sala tiene su conexión, su mapa y su partida.
// Lógica pura (sin DOM): se prueba en Node.

/**
 * Número de sala pedido en la dirección (1 si no hay o no vale).
 * @param {string} search la parte `?...` de la dirección
 */
export function roomFromSearch(search) {
  const raw = new URLSearchParams(search || '').get('sala');
  const n = raw && /^\d{1,3}$/.test(raw) ? Number(raw) : 1;
  return n >= 1 ? n : 1;
}

/** Espacio de Socket.IO de la sala `n` (igual que roomNamespace del servidor). */
export function roomNamespace(n) {
  return n <= 1 ? '/' : `/s${n}`;
}

/**
 * La misma dirección, en otra sala (la 1 va sin `sala`). Conserva lo demás (?debug, ?perf…).
 * @param {{ pathname: string, search: string, hash?: string }} loc
 * @param {number} n
 */
export function urlForRoom(loc, n) {
  const params = new URLSearchParams(loc.search || '');
  if (n <= 1) params.delete('sala');
  else params.set('sala', String(n));
  const q = params.toString().replace(/=(&|$)/g, '$1'); // (?debug sin valor se queda como estaba)
  return `${loc.pathname}${q ? `?${q}` : ''}${loc.hash || ''}`;
}

/** Texto del estado de una sala de la lista. @param {{ waiting: boolean, humans: number, bots: number, full: boolean }} r */
export function roomStatusText(r) {
  const people = r.humans === 1 ? '1 jugador' : `${r.humans} jugadores`;
  if (r.waiting) return r.humans ? `En espera · ${people}` : 'En espera · vacía';
  const bots = r.bots ? ` y ${r.bots} bots` : '';
  return `En partida · ${people}${bots}`;
}

/**
 * Orden de la lista para quien busca dónde entrar: primero las que esperan con gente, luego las vacías, al final las
 * que están en partida; dentro de cada grupo, por número.
 * @template {{ id: number, waiting: boolean, humans: number }} T
 * @param {T[]} rooms
 * @returns {T[]}
 */
export function sortRoomsForJoining(rooms) {
  const rank = (r) => (r.waiting ? (r.humans > 0 ? 0 : 1) : 2);
  return [...rooms].sort((a, b) => rank(a) - rank(b) || a.id - b.id);
}

/**
 * ¿Conviene ofrecerle otra sala a quien acaba de entrar? Sí cuando la suya está en partida: tendría que esperar mirando.
 * @param {{ id: number, waiting: boolean }[]} rooms
 * @param {number} current
 */
export function shouldOfferOtherRoom(rooms, current) {
  const mine = rooms.find((r) => r.id === current);
  return Boolean(mine) && !mine.waiting;
}
