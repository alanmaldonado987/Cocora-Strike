// client/js/ui/mapLoading.js
// Pantalla de carga del mapa de la partida. Ningún mapa se arma al abrir el juego ni en la sala: se arma al pulsar
// JUGAR (o al recibir el inicio de la partida, quien no es el anfitrión) y esta pantalla tapa la espera hasta que el
// mapa está en la GPU. Mismo aspecto que la de arranque (index.html), con el nombre del mapa y una barra que solo avanza.
// De fondo pasan las fotos de ese mapa (assets/ui/carga/<mapa>/, hechas con tools/capture_cargas.mjs).

import { MAP_IDS, isMaleconMapId, sanitizeMapId } from '../../../shared/maps.js';

const TIPS = [
  'Con <b>W + Espacio</b> saltas vallas, barriles y muros bajos.',
  'Al caer del avión, apunta hacia abajo para llegar primero al suelo.',
  'La tormenta se cierra: mira el mapa y muévete a tiempo.',
  'Cuidado con el río: si te quedas sin aire bajo el agua, te ahogas.',
  'Mantén <b>G</b> para cocinar la granada antes de lanzarla.'
];

export const PHOTOS_PER_MAP = 10;
const PHOTO_MS = 4500;
const FIRST_WAIT_MS = 1500;

const photoFolder = (mapId) => (isMaleconMapId(mapId) ? 'malecon_rio' : sanitizeMapId(mapId));

/** Las fotos de un mapa, barajadas (los sectores del Malecón usan las del mapa entero). */
export function loadingPhotos(mapId, random = Math.random) {
  const folder = photoFolder(mapId);
  const list = Array.from({ length: PHOTOS_PER_MAP }, (_, i) => `/assets/ui/carga/${folder}/${String(i + 1).padStart(2, '0')}.webp`);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function createMapLoading() {
  let el = null;
  let fill = null;
  let pct = null;
  let stage = null;
  let current = 0;
  let layers = [];
  let layer = 0;
  let photos = [];
  let timer = 0;
  let turn = 0; // cada show() descarta las fotos que aún venían del mapa anterior

  // Una foto de cada mapa ya descargada al abrir el juego: armar el mapa ocupa el hilo principal y, si la primera
  // se pidiera en ese momento, la pantalla quedaría en negro un buen rato
  const ready = new Map();
  for (const folder of new Set(MAP_IDS.map(photoFolder))) {
    const src = loadingPhotos(folder)[0];
    fetch(src)
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => blob && ready.set(folder, { src, url: URL.createObjectURL(blob) }))
      .catch(() => {});
  }

  /** Funde a la foto `i` cuando ya llegó (si falla, queda la anterior) y programa la siguiente. */
  function showPhoto(i, token) {
    const src = photos[i % photos.length];
    const img = new Image();
    const next = () => {
      if (token === turn) timer = window.setTimeout(() => showPhoto(i + 1, token), PHOTO_MS);
    };
    img.onload = () => {
      if (token !== turn) return;
      layer = 1 - layer;
      layers[layer].classList.remove('now');
      layers[layer].src = src;
      layers[layer].classList.add('show');
      layers[1 - layer].classList.remove('show');
      next();
    };
    img.onerror = next;
    img.src = src;
  }

  function stopPhotos() {
    turn++;
    window.clearTimeout(timer);
  }

  function build() {
    el = document.createElement('div');
    el.id = 'map-loading-screen';
    el.setAttribute('role', 'progressbar');
    el.setAttribute('aria-label', 'Cargando el mapa');
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', '100');
    el.innerHTML =
      '<img class="mls-photo" alt=""><img class="mls-photo" alt="">' +
      '<div class="mls-title"><div class="mls-top">Cargando mapa</div><div class="mls-name"></div></div>' +
      '<div class="mls-bottom"><div class="mls-row"><span class="mls-stage"></span><span class="mls-pct">0%</span></div>' +
      '<div class="mls-track"><div class="mls-fill"></div></div><div class="mls-tip"></div></div>';
    fill = el.querySelector('.mls-fill');
    pct = el.querySelector('.mls-pct');
    stage = el.querySelector('.mls-stage');
    layers = [...el.querySelectorAll('.mls-photo')];
    document.body.appendChild(el);
  }

  /** Resuelve cuando la imagen ya está en pantalla (o a los FIRST_WAIT_MS, para no retener la partida). */
  function painted(img) {
    const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    return new Promise((done) => {
      window.setTimeout(done, FIRST_WAIT_MS); // con la pestaña oculta no hay cuadros
      img.decode().catch(() => {}).then(frames).then(done);
    });
  }

  return {
    get active() {
      return Boolean(el && !el.classList.contains('done'));
    },
    /**
     * @param {string} mapName nombre del mapa (MAP_CATALOG)
     * @param {string} mapId de quién son las fotos de fondo
     * @returns {Promise<void>} cuando la primera foto ya se ve: hasta entonces no hay que ocupar el hilo principal
     */
    show(mapName, mapId) {
      if (!el) build();
      stopPhotos();
      for (const l of layers) l.classList.remove('show', 'now'); // sin la foto del mapa anterior
      photos = loadingPhotos(mapId);
      const first = ready.get(photoFolder(mapId));
      if (first) photos = [first.src, ...photos.filter((src) => src !== first.src)];
      layer = 0;
      layers[0].src = first ? first.url : photos[0];
      layers[0].classList.add('show', 'now'); // sin fundido: tiene que salir en el primer cuadro
      const token = turn;
      timer = window.setTimeout(() => showPhoto(1, token), PHOTO_MS);
      el.classList.remove('done');
      el.querySelector('.mls-name').textContent = mapName || '';
      el.querySelector('.mls-tip').innerHTML = TIPS[Math.floor(Math.random() * TIPS.length)];
      current = 0;
      this.set(2, 'Generando el terreno…');
      return painted(layers[0]);
    },
    /** Progreso 0-100 (solo avanza) y, si se da, el texto de la etapa. */
    set(value, text) {
      if (!el) return;
      current = Math.max(current, Math.min(100, Math.round(value)));
      fill.style.width = `${current}%`;
      pct.textContent = `${current}%`;
      el.setAttribute('aria-valuenow', String(current));
      if (text) stage.textContent = text;
    },
    hide() {
      if (!el || el.classList.contains('done')) return;
      stopPhotos();
      this.set(100, '¡Listo!');
      el.classList.add('done');
    }
  };
}
