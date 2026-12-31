// client/js/ui/roomsPanel.js
// Ventana de salas del menú: la lista de salas del servidor (GET /api/rooms: en cuál se espera, en cuál hay partida y
// cuánta gente hay), entrar a otra y abrir una nueva (POST /api/rooms). Cambiar de sala recarga la página con `?sala=N`
// (net/roomChoice.js). Se abre con el botón «Salas» y sola al entrar a una sala que ya está en partida, para elegir entre
// quedarse esperando o irse a una que esté en espera.

import { mapDisplayName } from './resurgenceText.js';
import { roomStatusText, sortRoomsForJoining, shouldOfferOtherRoom, urlForRoom } from '../net/roomChoice.js';

/** Cada cuánto se vuelve a pedir la lista con la ventana abierta (ms). */
const REFRESH_MS = 3000;

/**
 * @param {{ audio?: any, room: number, leave?: () => void, isInMatch?: () => boolean }} deps
 *   room: la sala de este navegador; leave: se despide del servidor antes de irse (para no dejar el cuerpo esperando);
 *   isInMatch: ¿está jugando ahora? (no se le abre sola encima de la partida)
 */
export function createRoomsPanel({ audio, room, leave = () => {}, isInMatch = () => false }) {
  const drawer = document.getElementById('lb-drawer-rooms');
  const list = document.getElementById('lb-rooms-list');
  const note = document.getElementById('lb-rooms-note');
  const create = document.getElementById('lb-rooms-create');
  const chip = document.getElementById('lb-rooms-chip');
  const chipNumber = document.getElementById('lb-rooms-number');
  if (!drawer || !list || !create || !chip) return { open() {}, close() {}, refresh: async () => null, checkOnEntry: async () => {} };
  if (chipNumber) chipNumber.textContent = String(room);
  let timer = null;
  let max = 0;

  const go = (n) => {
    if (n === room) return;
    try {
      leave();
    } catch {
      /* la página se va de todos modos */
    }
    window.location.assign(urlForRoom(window.location, n));
  };

  function render(rooms, offered) {
    if (note) {
      note.textContent = offered
        ? 'Tu sala está en partida. Puedes quedarte y entrar en la siguiente, o pasar a una sala que esté en espera.'
        : 'Cada sala es una partida aparte. Entra a una que esté en espera o abre una nueva.';
    }
    list.replaceChildren(
      ...sortRoomsForJoining(rooms).map((r) => {
        const row = document.createElement('div');
        row.className = `lb-room-row${r.id === room ? ' is-mine' : ''}${r.waiting ? ' is-waiting' : ' is-playing'}`;
        const info = document.createElement('div');
        info.className = 'lb-room-info';
        const title = document.createElement('strong');
        title.textContent = `Sala ${r.id}`;
        const status = document.createElement('span');
        status.textContent = `${roomStatusText(r)} · ${mapDisplayName(r.mapId)}`;
        info.append(title, status);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-primary lb-room-go';
        if (r.id === room) {
          btn.textContent = 'Estás aquí';
          btn.disabled = true;
        } else if (r.full) {
          btn.textContent = 'Llena';
          btn.disabled = true;
        } else {
          btn.textContent = r.waiting ? 'Entrar' : 'Entrar a mirar';
          btn.addEventListener('click', () => {
            audio?.playUiClick?.();
            go(r.id);
          });
        }
        row.append(info, btn);
        return row;
      })
    );
    create.disabled = max > 0 && rooms.length >= max;
    create.textContent = create.disabled ? `Ya hay ${rooms.length} salas (el máximo)` : 'Abrir una sala nueva';
  }

  /** Pide la lista y la pinta. @returns {Promise<{ id: number, waiting: boolean }[] | null>} */
  async function refresh(offered = false) {
    try {
      const res = await fetch('/api/rooms', { cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      max = Number(data.max) || 0;
      const rooms = Array.isArray(data.rooms) ? data.rooms : [];
      // (el aviso de «tu sala está en partida» solo mientras siga en partida: si termina, la lista de siempre)
      if (!drawer.classList.contains('hidden')) render(rooms, (offered || drawer.dataset.offered === '1') && shouldOfferOtherRoom(rooms, room));
      return rooms;
    } catch {
      return null;
    }
  }

  function close() {
    drawer.classList.add('hidden');
    drawer.dataset.offered = '';
    clearInterval(timer);
    timer = null;
  }

  async function open(offered = false) {
    drawer.dataset.offered = offered ? '1' : '';
    drawer.classList.remove('hidden');
    list.replaceChildren();
    if (note) note.textContent = 'Buscando salas…';
    const rooms = await refresh(offered);
    if (!rooms && note) note.textContent = 'No se pudo leer la lista de salas. Vuelve a intentarlo en un momento.';
    clearInterval(timer);
    timer = setInterval(() => refresh(), REFRESH_MS);
  }

  chip.addEventListener('click', () => {
    audio?.playUiClick?.();
    open(false);
  });
  drawer.querySelector('.lb-drawer-close')?.addEventListener('click', close);
  drawer.addEventListener('click', (ev) => {
    if (ev.target === drawer) close();
  });
  // Encima de la partida (espectador): un clic aquí no es «siguiente jugador» ni captura el ratón
  for (const type of ['mousedown', 'mouseup', 'click', 'contextmenu']) drawer.addEventListener(type, (ev) => ev.stopPropagation());
  create.addEventListener('click', async () => {
    audio?.playUiClick?.();
    create.disabled = true;
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      const data = await res.json();
      if (res.ok && Number.isInteger(data.id)) go(data.id);
      else if (note) note.textContent = 'Ya no caben más salas en este servidor. Entra a una de la lista.';
    } catch {
      if (note) note.textContent = 'No se pudo abrir la sala. Vuelve a intentarlo.';
    }
    refresh();
  });

  return {
    open,
    close,
    refresh,
    /**
     * Al entrar: si la sala de este navegador ya no existe (el servidor se reinició) vuelve a la 1; si está en partida,
     * ofrece las demás.
     */
    async checkOnEntry() {
      const rooms = await refresh();
      if (!rooms) return;
      if (room > 1 && !rooms.some((r) => r.id === room)) {
        window.location.replace(urlForRoom(window.location, 1));
        return;
      }
      if (rooms.length > 0 && shouldOfferOtherRoom(rooms, room) && !isInMatch()) open(true);
    }
  };
}
