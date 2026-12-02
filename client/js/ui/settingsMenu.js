// client/js/ui/settingsMenu.js
// Ventana de Ajustes (desde el lobby con el botón ⚙ o en partida desde el menú Esc). Pestañas:
//   General  — sensibilidad del ratón, invertir eje Y, campo de visión, contador de FPS;
//   Audio    — volumen general, música, ambiente, efectos y cada tipo de efecto (armas, explosiones, jugador…);
//   Gráficos — calidad baja / media / alta (se aplica al recargar la página);
//   Controles — tecla de cada acción (clic en la tecla y pulsar la nueva; Esc cancela).
// Todo se guarda al momento en el navegador (core/settings.js).

import {
  KEY_ACTIONS,
  getSettings,
  updateSettings,
  resetSettings,
  keyForAction,
  keyLabel
} from '../core/settings.js';
import { readQualityPreset, resolveQualityId, clearAutoDowngrade } from '../core/quality.js';

const QUALITY_KEY = 'cocora.calidad';
const QUALITY_LABEL = { auto: 'Automática (recomendada)', minima: 'Mínima (PC muy modesto)', baja: 'Baja (más FPS)', media: 'Media', alta: 'Alta (más detalle)' };
// Teclas que no se pueden asignar (las usa el navegador o el juego para otra cosa)
const RESERVED = new Set(['Escape', 'Tab', 'F5', 'F11', 'F12', 'MetaLeft', 'MetaRight']);

/**
 * @param {{ onClose?: () => void }} [deps]
 */
export function createSettingsMenu({ onClose } = {}) {
  const el = document.createElement('div');
  el.id = 'settings-menu';
  el.className = 'set-menu hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Ajustes');
  el.innerHTML = `
    <div class="set-box">
      <header class="set-head">
        <h2>⚙ Ajustes</h2>
        <button type="button" class="set-close" data-act="close" aria-label="Cerrar">✕</button>
      </header>
      <nav class="set-tabs" role="tablist">
        <button type="button" data-tab="general" class="active">General</button>
        <button type="button" data-tab="audio">Audio</button>
        <button type="button" data-tab="graficos">Gráficos</button>
        <button type="button" data-tab="controles">Controles</button>
      </nav>
      <div class="set-body">
        <section data-pane="general">
          <label class="set-row"><span>Sensibilidad del ratón</span>
            <input type="range" min="0.2" max="3" step="0.05" data-k="sensitivity"><output></output></label>
          <label class="set-row"><span>Invertir eje vertical</span>
            <input type="checkbox" data-k="invertY"></label>
          <label class="set-row"><span>Campo de visión</span>
            <input type="range" min="-15" max="20" step="1" data-k="fov"><output></output></label>
          <label class="set-row"><span>Mostrar contador de FPS</span>
            <input type="checkbox" data-k="showFps"></label>
        </section>
        <section data-pane="audio" class="hidden">
          <label class="set-row"><span>Volumen general</span>
            <input type="range" min="0" max="1" step="0.05" data-k="volMaster"><output></output></label>
          <label class="set-row"><span>Música</span>
            <input type="range" min="0" max="1" step="0.05" data-k="volMusic"><output></output></label>
          <label class="set-row"><span>Efectos (todos)</span>
            <input type="range" min="0" max="1" step="0.05" data-k="volSfx"><output></output></label>
          <label class="set-row set-sub"><span>Armas (disparos, recargas)</span>
            <input type="range" min="0" max="1" step="0.05" data-k="volWeapons"><output></output></label>
          <label class="set-row set-sub"><span>Explosiones y granadas</span>
            <input type="range" min="0" max="1" step="0.05" data-k="volExplosions"><output></output></label>
          <label class="set-row set-sub"><span>Jugador (pasos, saltos, voz)</span>
            <input type="range" min="0" max="1" step="0.05" data-k="volPlayer"><output></output></label>
          <label class="set-row set-sub"><span>Mundo (puertas, vidrios, animales)</span>
            <input type="range" min="0" max="1" step="0.05" data-k="volWorld"><output></output></label>
          <label class="set-row set-sub"><span>Avisos (impactos, recoger, victoria)</span>
            <input type="range" min="0" max="1" step="0.05" data-k="volUi"><output></output></label>
          <label class="set-row"><span>Ambiente (selva, viento)</span>
            <input type="range" min="0" max="1" step="0.05" data-k="volAmbience"><output></output></label>
        </section>
        <section data-pane="graficos" class="hidden">
          <label class="set-row"><span>Calidad gráfica</span>
            <select data-quality>
              ${Object.entries(QUALITY_LABEL).map(([id, l]) => `<option value="${id}">${l}</option>`).join('')}
            </select></label>
          <p class="set-note" data-quality-note></p>
        </section>
        <section data-pane="controles" class="hidden">
          <p class="set-note">Haz clic en una tecla y pulsa la nueva (Esc cancela). Los números 1–9 de las armas no cambian.</p>
          <div class="set-keys"></div>
        </section>
      </div>
      <footer class="set-foot">
        <button type="button" class="spec-btn" data-act="reset">↺ Valores de fábrica</button>
        <button type="button" class="spec-btn spec-btn-primary" data-act="close">Listo</button>
      </footer>
    </div>`;
  document.body.appendChild(el);

  const keysBox = el.querySelector('.set-keys');
  const qualitySel = el.querySelector('[data-quality]');
  const qualityNote = el.querySelector('[data-quality-note]');
  let capturing = null; // id de la acción que espera tecla

  const fmt = {
    sensitivity: (v) => `${(+v).toFixed(2)}×`,
    fov: (v) => (+v > 0 ? `+${v}°` : `${v}°`),
    volMaster: (v) => `${Math.round(v * 100)}%`,
    volMusic: (v) => `${Math.round(v * 100)}%`,
    volSfx: (v) => `${Math.round(v * 100)}%`,
    volAmbience: (v) => `${Math.round(v * 100)}%`,
    volWeapons: (v) => `${Math.round(v * 100)}%`,
    volExplosions: (v) => `${Math.round(v * 100)}%`,
    volPlayer: (v) => `${Math.round(v * 100)}%`,
    volWorld: (v) => `${Math.round(v * 100)}%`,
    volUi: (v) => `${Math.round(v * 100)}%`
  };

  function renderKeys() {
    keysBox.innerHTML = KEY_ACTIONS.map((a) => {
      const code = keyForAction(a.id);
      const changed = code !== a.code;
      const label = capturing === a.id ? 'Pulsa una tecla…' : keyLabel(code);
      return `<div class="set-key-row"><span>${a.label}</span>
        <button type="button" class="set-key${capturing === a.id ? ' capturing' : ''}${changed ? ' changed' : ''}" data-bind="${a.id}">${label}</button></div>`;
    }).join('');
  }

  function render() {
    const s = getSettings();
    for (const input of el.querySelectorAll('[data-k]')) {
      const k = input.dataset.k;
      if (input.type === 'checkbox') input.checked = Boolean(s[k]);
      else input.value = String(s[k]);
      const out = input.parentElement.querySelector('output');
      if (out) out.textContent = fmt[k] ? fmt[k](s[k]) : String(s[k]);
    }
    const active = readQualityPreset().id;
    let saved = 'auto';
    try {
      saved = localStorage.getItem(QUALITY_KEY) || 'auto';
    } catch {}
    qualitySel.value = saved;
    qualityNote.textContent =
      resolveQualityId(saved) !== active
        ? '⚠ La nueva calidad se aplica al recargar la página (fuera de partida se recarga sola al cerrar).'
        : saved === 'auto'
        ? `Automática: este equipo usa «${QUALITY_LABEL[active]}». Si en partida no llega, baja un escalón sola.`
        : 'Baja / Mínima: menos resolución, sombras y vegetación. Úsalas si el juego va a tirones.';
    renderKeys();
  }

  el.addEventListener('input', (e) => {
    const input = e.target.closest('[data-k]');
    if (!input) return;
    const k = input.dataset.k;
    updateSettings({ [k]: input.type === 'checkbox' ? input.checked : Number(input.value) });
    const out = input.parentElement.querySelector('output');
    if (out && fmt[k]) out.textContent = fmt[k](getSettings()[k]);
  });

  qualitySel.addEventListener('change', () => {
    try {
      if (qualitySel.value === 'auto') localStorage.removeItem(QUALITY_KEY);
      else localStorage.setItem(QUALITY_KEY, qualitySel.value);
    } catch {}
    clearAutoDowngrade();
    render();
  });

  el.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (tab) {
      for (const t of el.querySelectorAll('[data-tab]')) t.classList.toggle('active', t === tab);
      for (const p of el.querySelectorAll('[data-pane]')) p.classList.toggle('hidden', p.dataset.pane !== tab.dataset.tab);
      capturing = null;
      renderKeys();
      return;
    }
    const bind = e.target.closest('[data-bind]');
    if (bind) {
      capturing = capturing === bind.dataset.bind ? null : bind.dataset.bind;
      renderKeys();
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') close();
    else if (act === 'reset') {
      resetSettings();
      try {
        localStorage.removeItem(QUALITY_KEY);
      } catch {}
      capturing = null;
      render();
    }
    // Clic en el fondo oscuro: cerrar
    if (e.target === el) close();
  });

  /** Asigna la tecla a la acción; si otra acción la usaba, se intercambian. */
  function assign(actionId, code) {
    const keys = { ...getSettings().keys };
    const prev = keyForAction(actionId);
    for (const a of KEY_ACTIONS) {
      if (a.id !== actionId && keyForAction(a.id) === code) keys[a.id] = prev;
    }
    keys[actionId] = code;
    // Las que vuelven a su tecla de fábrica no se guardan
    for (const a of KEY_ACTIONS) if (keys[a.id] === a.code) delete keys[a.id];
    updateSettings({ keys });
  }

  // Fase de captura en window: llega antes que los atajos del juego y los detiene
  window.addEventListener(
    'keydown',
    (e) => {
      if (el.classList.contains('hidden')) return;
      e.stopImmediatePropagation();
      if (capturing) {
        e.preventDefault();
        if (e.code !== 'Escape' && !RESERVED.has(e.code) && !/^Digit[0-9]$/.test(e.code)) assign(capturing, e.code);
        capturing = null;
        renderKeys();
      } else if (e.code === 'Escape') {
        close();
      }
    },
    true
  );

  function open(tab = 'general') {
    capturing = null;
    render();
    el.querySelector(`[data-tab="${tab}"]`)?.click();
    el.classList.remove('hidden');
  }
  function close() {
    if (el.classList.contains('hidden')) return;
    capturing = null;
    el.classList.add('hidden');
    // La calidad elegida difiere de la que está funcionando: hace falta recargar para aplicarla
    onClose?.({ needsReload: resolveQualityId(qualitySel.value) !== readQualityPreset().id });
  }

  return { open, close, isOpen: () => !el.classList.contains('hidden'), isCapturing: () => capturing !== null };
}
