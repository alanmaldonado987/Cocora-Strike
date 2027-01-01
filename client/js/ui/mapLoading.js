// client/js/ui/mapLoading.js
// Pantalla de carga del mapa de la partida. Ningún mapa se arma al abrir el juego ni en la sala: se arma al pulsar
// JUGAR (o al recibir el inicio de la partida, quien no es el anfitrión) y esta pantalla tapa la espera hasta que el
// mapa está en la GPU. Mismo aspecto que la de arranque (index.html), con el nombre del mapa y una barra que solo avanza.
// De fondo pasan las fotos de ese mapa (assets/ui/carga/<mapa>/, hechas con tools/capture_cargas.mjs).
// Un modo puede traer su propia pantalla (LOADING_THEMES): el Modo Zombie, con sus escenas de combate
// (assets/ui/carga/zombis/, de tools/capture_cargas_zombis.mjs), su título, sus consejos y la barra en rojo.

import { MAP_IDS, isMaleconMapId, sanitizeMapId } from '../../../shared/maps.js';

const TIPS = [
  'Con <b>W + Espacio</b> saltas vallas, barriles y muros bajos.',
  'Al caer del avión, apunta hacia abajo para llegar primero al suelo.',
  'La tormenta se cierra: mira el mapa y muévete a tiempo.',
  'Cuidado con el río: si te quedas sin aire bajo el agua, te ahogas.',
  'Mantén <b>G</b> para cocinar la granada antes de lanzarla.'
];

/** Pantallas de carga propias de un modo: carpeta y número de fotos, título, consejos y clase de estilo. */
export const LOADING_THEMES = Object.freeze({
  zombies: Object.freeze({
    folder: 'zombis',
    photos: 6,
    top: 'Modo Zombie',
    name: 'Sobrevive a la horda',
    tips: Object.freeze([
      'Un tiro a la <b>cabeza</b> tumba a cualquier zombi.',
      'Dispara a las <b>piernas</b>: sin ellas solo pueden arrastrarse.',
      'Cada impacto da puntos. Gástalos en <b>barreras</b>, armas y ventajas.',
      'Si caes, vuelves al empezar la ronda siguiente… si alguien sigue en pie.',
      'Entre más sean ustedes, más zombis salen, más rápidos y más fuertes.',
      'Recoge los <b>potenciadores</b> que sueltan: valen para todo el equipo.'
    ])
  })
});

export const PHOTOS_PER_MAP = 10;
const PHOTO_MS = 4500;
const FIRST_WAIT_MS = 1500;

const photoFolder = (mapId) => (isMaleconMapId(mapId) ? 'malecon_rio' : sanitizeMapId(mapId));

/**
 * Las fotos de un mapa, barajadas (los sectores del Malecón usan las del mapa entero). Con `theme`, las de ese modo.
 * @param {string} mapId
 * @param {() => number} [random]
 * @param {string | null} [theme] clave de LOADING_THEMES
 */
export function loadingPhotos(mapId, random = Math.random, theme = null) {
  const own = LOADING_THEMES[theme];
  const folder = own ? own.folder : photoFolder(mapId);
  const list = Array.from({ length: own ? own.photos : PHOTOS_PER_MAP }, (_, i) => `/assets/ui/carga/${folder}/${String(i + 1).padStart(2, '0')}.webp`);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** Clips opcionales de carga (<video> decodificado fuera del hilo JS; si no existen, quedan las fotos). */
export const LOADING_VIDEOS = Object.freeze({
  plane: '/assets/video/load_plane.mp4',
  zombies: '/assets/video/load_zombis.mp4'
});

/**
 * Ruta del video opcional para la pantalla de carga, o null si ese mapa/modo usa solo fotos.
 * @param {string} mapId
 * @param {string | null} [theme]
 * @param {boolean} [usesPlane]
 */
export function loadingVideoSrc(mapId, theme = null, usesPlane = false) {
  if (theme && LOADING_VIDEOS[theme]) return LOADING_VIDEOS[theme];
  if (usesPlane && LOADING_VIDEOS.plane) return LOADING_VIDEOS.plane;
  return null;
}

export function createMapLoading() {
  let el = null;
  let fill = null;
  let pct = null;
  let stage = null;
  let video = null;
  let current = 0;
  let layers = [];
  let layer = 0;
  let photos = [];
  let timer = 0;
  let turn = 0; // cada show() descarta las fotos que aún venían del mapa anterior

  // Una foto de cada mapa ya descargada al abrir el juego: armar el mapa ocupa el hilo principal y, si la primera
  // se pidiera en ese momento, la pantalla quedaría en negro un buen rato
  const ready = new Map();
  const first = [...new Set(MAP_IDS.map(photoFolder))].map((folder) => [folder, loadingPhotos(folder)[0]]);
  for (const [theme, own] of Object.entries(LOADING_THEMES)) first.push([own.folder, loadingPhotos('', Math.random, theme)[0]]);
  for (const [folder, src] of first) {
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

  function stopVideo() {
    if (!video) return;
    video.classList.remove('show');
    video.pause();
    if (video.hasAttribute('src')) {
      video.removeAttribute('src');
      video.load();
    }
  }

  function startVideo(src, token) {
    if (!video || !src) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    video.classList.remove('show');
    video.onplaying = () => {
      if (token === turn) video.classList.add('show');
    };
    video.onerror = () => {
      if (token === turn) video.classList.remove('show');
    };
    video.src = src;
    video.play()?.catch(() => {});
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
      '<video class="mls-video" autoplay muted loop playsinline preload="metadata" aria-hidden="true"></video>' +
      '<div class="mls-title"><div class="mls-top">Cargando mapa</div><div class="mls-name"></div></div>' +
      '<div class="mls-bottom"><div class="mls-row"><span class="mls-stage"></span><span class="mls-pct">0%</span></div>' +
      '<div class="mls-track"><div class="mls-fill"></div></div><div class="mls-tip"></div></div>';
    fill = el.querySelector('.mls-fill');
    pct = el.querySelector('.mls-pct');
    stage = el.querySelector('.mls-stage');
    layers = [...el.querySelectorAll('.mls-photo')];
    video = el.querySelector('.mls-video');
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
     * @param {string | null} [theme] pantalla propia de un modo (LOADING_THEMES), o la del mapa
     * @param {{ video?: boolean, usesPlane?: boolean }} [opts] video nunca bloquea la resolución de show()
     * @returns {Promise<void>} cuando la primera foto ya se ve: hasta entonces no hay que ocupar el hilo principal
     */
    show(mapName, mapId, theme = null, opts = {}) {
      if (!el) build();
      stopPhotos();
      stopVideo();
      const own = LOADING_THEMES[theme] || null;
      for (const key of Object.keys(LOADING_THEMES)) el.classList.toggle(`mls-${key}`, key === theme);
      for (const l of layers) l.classList.remove('show', 'now'); // sin la foto del mapa anterior
      photos = loadingPhotos(mapId, Math.random, theme);
      const first = ready.get(own ? own.folder : photoFolder(mapId));
      if (first) photos = [first.src, ...photos.filter((src) => src !== first.src)];
      layer = 0;
      layers[0].src = first ? first.url : photos[0];
      layers[0].classList.add('show', 'now'); // sin fundido: tiene que salir en el primer cuadro
      const token = turn;
      timer = window.setTimeout(() => showPhoto(1, token), PHOTO_MS);
      if (opts.video) {
        const videoSrc = loadingVideoSrc(mapId, theme, Boolean(opts.usesPlane));
        if (videoSrc) startVideo(videoSrc, token);
      }
      el.classList.remove('done');
      const tips = own ? own.tips : TIPS;
      el.querySelector('.mls-top').textContent = own ? `${own.top}${mapName ? ` · ${mapName}` : ''}` : 'Cargando mapa';
      el.querySelector('.mls-name').textContent = own ? own.name : mapName || '';
      el.querySelector('.mls-tip').innerHTML = tips[Math.floor(Math.random() * tips.length)];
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
      stopVideo();
      this.set(100, '¡Listo!');
      el.classList.add('done');
    }
  };
}
