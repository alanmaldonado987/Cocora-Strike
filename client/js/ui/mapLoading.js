// client/js/ui/mapLoading.js
// Pantalla de carga del mapa de la partida. Ningún mapa se arma al abrir el juego ni en la sala: se arma al pulsar
// JUGAR (o al recibir el inicio de la partida, quien no es el anfitrión) y esta pantalla tapa la espera hasta que el
// mapa está en la GPU. Mismo aspecto que la de arranque (index.html), con el nombre del mapa y una barra que solo avanza.

const TIPS = [
  'Con <b>W + Espacio</b> saltas vallas, barriles y muros bajos.',
  'Al caer del avión, apunta hacia abajo para llegar primero al suelo.',
  'La tormenta se cierra: mira el mapa y muévete a tiempo.',
  'Cuidado con el río: si te quedas sin aire bajo el agua, te ahogas.',
  'Mantén <b>G</b> para cocinar la granada antes de lanzarla.'
];

export function createMapLoading() {
  let el = null;
  let fill = null;
  let pct = null;
  let stage = null;
  let current = 0;

  function build() {
    el = document.createElement('div');
    el.id = 'map-loading-screen';
    el.setAttribute('role', 'progressbar');
    el.setAttribute('aria-label', 'Cargando el mapa');
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', '100');
    el.innerHTML =
      '<div class="mls-title"><div class="mls-top">Cargando mapa</div><div class="mls-name"></div></div>' +
      '<div class="mls-bottom"><div class="mls-row"><span class="mls-stage"></span><span class="mls-pct">0%</span></div>' +
      '<div class="mls-track"><div class="mls-fill"></div></div><div class="mls-tip"></div></div>';
    fill = el.querySelector('.mls-fill');
    pct = el.querySelector('.mls-pct');
    stage = el.querySelector('.mls-stage');
    document.body.appendChild(el);
  }

  return {
    get active() {
      return Boolean(el && !el.classList.contains('done'));
    },
    /** @param {string} mapName nombre del mapa (MAP_CATALOG) */
    show(mapName) {
      if (!el) build();
      el.classList.remove('done');
      el.querySelector('.mls-name').textContent = mapName || '';
      el.querySelector('.mls-tip').innerHTML = TIPS[Math.floor(Math.random() * TIPS.length)];
      current = 0;
      this.set(2, 'Generando el terreno…');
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
      this.set(100, '¡Listo!');
      el.classList.add('done');
    }
  };
}
