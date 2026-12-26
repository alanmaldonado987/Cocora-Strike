// client/js/ui/novedades.js
// Ventana de novedades del lobby. Las entradas están en client/novedades.json (la más nueva tiene el `id` más alto) y
// el navegador guarda el id de la última que el jugador vio: al entrar se abre sola con las que salieron después.
// Quien entra por primera vez no la ve; quien ya jugaba y nunca la vio, recibe las últimas.
// Con cuenta en el servidor, lo visto también se guarda allí (onSeen / setSeen).

const SEEN_KEY = 'cocora.novedades.vista';
const NICK_KEY = 'cocora.nickname'; // el de playerStats.js: si existe, este navegador ya jugó
/** Tope de entradas que se muestran de una vez (al abrirse sola y con el botón). */
export const NEWS_MAX_SHOWN = 4;

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Deja solo las entradas bien formadas, de la más nueva a la más vieja.
 * @param {unknown} raw contenido de novedades.json
 * @returns {{ id: number, fecha: string, titulo: string, cambios: string[] }[]}
 */
export function sanitizeNews(raw) {
  if (!Array.isArray(raw)) return [];
  const byId = new Map();
  for (const e of raw) {
    const id = Number(e?.id);
    const cambios = Array.isArray(e?.cambios) ? e.cambios.filter((c) => typeof c === 'string' && c.trim()) : [];
    if (!Number.isInteger(id) || id < 1 || typeof e.titulo !== 'string' || !e.titulo.trim() || !cambios.length) continue;
    byId.set(id, { id, fecha: typeof e.fecha === 'string' ? e.fecha : '', titulo: e.titulo.trim(), cambios });
  }
  return [...byId.values()].sort((a, b) => b.id - a.id);
}

/**
 * Qué entradas se le abren solas a este jugador.
 * @param {{ id: number }[]} entries ya ordenadas (sanitizeNews)
 * @param {number | null} seen id de la última vista, o null si nunca vio la ventana
 * @param {boolean} returning ¿este navegador ya había jugado?
 */
export function pendingNews(entries, seen, returning) {
  if (seen === null) return returning ? entries.slice(0, NEWS_MAX_SHOWN) : [];
  return entries.filter((e) => e.id > seen).slice(0, NEWS_MAX_SHOWN);
}

/** '2026-12-25' → '25 de diciembre de 2026' (sin pasar por Date: no depende de la zona horaria). */
export function formatNewsDate(fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (!m || !MONTHS[Number(m[2]) - 1]) return '';
  return `${Number(m[3])} de ${MONTHS[Number(m[2]) - 1]} de ${m[1]}`;
}

function readSeen() {
  try {
    const v = localStorage.getItem(SEEN_KEY);
    return v === null || !Number.isFinite(Number(v)) ? null : Number(v);
  } catch {
    return null;
  }
}

function writeSeen(id) {
  try {
    localStorage.setItem(SEEN_KEY, String(id));
  } catch {
    /* sin almacenamiento: se volverá a mostrar */
  }
}

function hasPlayedBefore() {
  try {
    return Boolean(localStorage.getItem(NICK_KEY));
  } catch {
    return false;
  }
}

/**
 * @param {{ audio?: { init?: () => void, playSelect?: () => void }, url?: string, onSeen?: (id: number) => void }} [deps]
 *   onSeen: el jugador cerró la ventana habiendo visto hasta esa entrada (se avisa a su cuenta)
 */
export function createNewsModal({ audio, url = '/novedades.json', onSeen } = {}) {
  const drawer = document.getElementById('lb-drawer-news');
  const list = document.getElementById('lb-news-list');
  const button = document.getElementById('lb-news-chip');
  if (!drawer || !list || !button) return { open() {}, close() {}, seen: () => null, setSeen() {} };
  /** @type {ReturnType<typeof sanitizeNews>} */
  let entries = [];
  // Se mira ya: la entrada automática a la sala guarda el apodo antes de que lleguen las novedades
  const returning = hasPlayedBefore();

  function render(shown, fresh) {
    list.replaceChildren(
      ...shown.map((e) => {
        const item = document.createElement('article');
        item.className = 'lb-news-entry';
        const head = document.createElement('header');
        const title = document.createElement('h3');
        title.textContent = e.titulo;
        head.append(title);
        if (fresh.has(e.id)) {
          const tag = document.createElement('span');
          tag.className = 'lb-news-tag';
          tag.textContent = 'Nuevo';
          head.append(tag);
        }
        const date = document.createElement('time');
        date.textContent = formatNewsDate(e.fecha);
        head.append(date);
        const ul = document.createElement('ul');
        for (const c of e.cambios) {
          const li = document.createElement('li');
          li.textContent = c;
          ul.append(li);
        }
        item.append(head, ul);
        return item;
      })
    );
  }

  function open(shown, fresh = new Set()) {
    if (!shown.length) return;
    render(shown, fresh);
    drawer.classList.remove('hidden');
    list.scrollTop = 0;
  }

  /** Al cerrar queda vista la más nueva: no vuelve a abrirse sola hasta que salga otra. */
  function close() {
    if (drawer.classList.contains('hidden')) return;
    drawer.classList.add('hidden');
    if (entries.length) {
      writeSeen(entries[0].id);
      onSeen?.(entries[0].id);
    }
    button.classList.remove('has-news');
  }

  drawer.addEventListener('click', (e) => {
    if (e.target === drawer || e.target.closest('.lb-drawer-close, #lb-news-ok')) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  button.addEventListener('click', () => {
    audio?.init?.();
    audio?.playSelect?.();
    const seen = readSeen();
    open(entries.slice(0, NEWS_MAX_SHOWN), new Set(entries.filter((e) => seen !== null && e.id > seen).map((e) => e.id)));
  });

  fetch(url, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : []))
    .then((raw) => {
      entries = sanitizeNews(raw);
      if (!entries.length) return;
      button.classList.remove('hidden');
      const seen = readSeen();
      const pending = pendingNews(entries, seen, returning);
      if (!pending.length) {
        if (seen === null) writeSeen(entries[0].id); // jugador nuevo: empieza al día
        return;
      }
      button.classList.add('has-news');
      open(pending, new Set(pending.map((e) => e.id)));
    })
    .catch(() => {
      /* sin novedades: el botón sigue oculto */
    });

  return {
    open: () => open(entries.slice(0, NEWS_MAX_SHOWN)),
    close,
    /** Última entrada vista en este navegador (0 si ninguna). */
    seen: () => readSeen() ?? 0,
    /** La cuenta dice que ya vio hasta esta entrada (en otro momento o en otro equipo): no se le vuelve a avisar. */
    setSeen(id) {
      if (!(id > (readSeen() ?? 0))) return;
      writeSeen(id);
      if (entries.length && id >= entries[0].id) button.classList.remove('has-news');
    }
  };
}
