// client/js/ui/cinematicOverlay.js
// Capa visual de las cinemáticas 3D (intro del avión y extracción de ganadores): barras letterbox, placa táctica con
// título y subtítulo, barra de progreso y botón/tecla para saltar. Mientras está activa pone `body.cinematic-on` para
// ocultar el HUD sin tocar sus clases internas (mismo patrón que player/killcam.js).

import { GAME_FONT } from './gameFont.js';

const ACCENTS = Object.freeze({
  gold: '#facc15',
  cyan: '#38bdf8',
  red: '#ff4d4f'
});

/**
 * Crea el overlay DOM de cinemáticas (uno por página, reutilizable entre intro del avión y extracción final).
 * @param {{ onSkip?: () => void }} [opts]
 */
export function createCinematicOverlay({ onSkip } = {}) {
  const style = document.createElement('style');
  style.textContent = `
    #cinematic-overlay {
      position: fixed; inset: 0; z-index: 46; pointer-events: none;
      opacity: 0; visibility: hidden;
      transition: opacity .3s ease, visibility 0s .3s;
      font-family: ${GAME_FONT}; color: #f8fafc; text-transform: uppercase;
      --cin-accent: ${ACCENTS.gold};
    }
    #cinematic-overlay.on {
      opacity: 1; visibility: visible;
      transition: opacity .3s ease;
    }
    body.cinematic-on #hud-screen,
    body.cinematic-on #damage-indicator,
    body.cinematic-on #damage-flash,
    body.cinematic-on #storm-vignette,
    body.cinematic-on #target-hud {
      visibility: hidden;
    }
    #cinematic-overlay .cin-bar {
      position: absolute; left: 0; right: 0; height: 7vh; min-height: 36px; max-height: 76px;
      background: #05070b; transform: scaleY(0); transition: transform .38s cubic-bezier(.22,.61,.36,1);
    }
    #cinematic-overlay .cin-bar-top { top: 0; transform-origin: top center; }
    #cinematic-overlay .cin-bar-bot { bottom: 0; transform-origin: bottom center; }
    #cinematic-overlay.on .cin-bar { transform: scaleY(1); }
    #cinematic-overlay .cin-vig {
      position: absolute; inset: 0;
      background:
        linear-gradient(180deg, rgba(4,6,10,.55) 0%, transparent 20%, transparent 72%, rgba(4,6,10,.78) 100%),
        radial-gradient(ellipse at center, transparent 60%, rgba(4,6,10,.45) 100%);
    }
    #cinematic-overlay .cin-plate {
      position: absolute; left: clamp(20px, 4vw, 56px); bottom: calc(7vh + clamp(16px, 3vh, 36px));
      max-width: min(620px, 86vw);
      padding-left: 14px; border-left: 3px solid var(--cin-accent);
      opacity: 0; transform: translateY(10px);
      transition: opacity .4s ease .15s, transform .4s ease .15s;
    }
    #cinematic-overlay.on .cin-plate { opacity: 1; transform: translateY(0); }
    #cinematic-overlay .cin-kicker {
      font-size: clamp(11px, 1.1vw, 14px); font-weight: 800; letter-spacing: .28em;
      color: var(--cin-accent); text-shadow: 0 2px 6px rgba(0,0,0,.85);
    }
    #cinematic-overlay .cin-title {
      font-size: clamp(24px, 3.6vw, 48px); font-weight: 900; font-style: italic; line-height: 1.05;
      margin-top: 4px; text-shadow: 0 3px 12px rgba(0,0,0,.85);
    }
    #cinematic-overlay .cin-sub {
      font-size: clamp(12px, 1.15vw, 15px); font-weight: 600; letter-spacing: .12em;
      color: #e2e8f0; margin-top: 6px; text-shadow: 0 1px 6px rgba(0,0,0,.9);
    }
    #cinematic-overlay .cin-skip {
      position: absolute; right: clamp(18px, 3vw, 42px); bottom: calc(7vh + clamp(14px, 2.4vh, 28px));
      pointer-events: auto; cursor: pointer;
      display: inline-flex; align-items: center; gap: 8px;
      padding: 7px 14px; border: 1px solid rgba(255,255,255,.28); border-radius: 4px;
      background: rgba(8, 12, 18, .66); color: #f8fafc;
      font-family: inherit; font-size: 12px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase;
      text-shadow: 0 1px 3px #000; transition: background .15s, border-color .15s;
    }
    #cinematic-overlay .cin-skip:hover { background: rgba(20, 28, 42, .88); border-color: var(--cin-accent); }
    #cinematic-overlay .cin-skip b {
      padding: 1px 6px; background: #f8fafc; color: #090d14; text-shadow: none; letter-spacing: .04em;
    }
    #cinematic-overlay .cin-prog {
      position: absolute; left: 0; bottom: 0; height: 3px; width: 0;
      background: var(--cin-accent); box-shadow: 0 0 10px var(--cin-accent);
    }
    @media (max-width: 760px) {
      #cinematic-overlay .cin-bar { height: 4.5vh; min-height: 22px; }
      #cinematic-overlay .cin-plate { bottom: calc(4.5vh + 14px); }
      #cinematic-overlay .cin-skip { top: calc(4.5vh + 10px); bottom: auto; right: 14px; }
    }
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'cinematic-overlay';
  root.setAttribute('aria-live', 'polite');
  root.innerHTML =
    '<div class="cin-vig"></div>' +
    '<div class="cin-bar cin-bar-top"></div>' +
    '<div class="cin-bar cin-bar-bot"></div>' +
    '<div class="cin-plate">' +
      '<div class="cin-kicker"></div>' +
      '<div class="cin-title"></div>' +
      '<div class="cin-sub"></div>' +
    '</div>' +
    '<button type="button" class="cin-skip"><b>ESPACIO</b><span>SALTAR</span></button>' +
    '<div class="cin-prog"></div>';
  document.body.appendChild(root);

  const kickerEl = root.querySelector('.cin-kicker');
  const titleEl = root.querySelector('.cin-title');
  const subEl = root.querySelector('.cin-sub');
  const skipBtn = root.querySelector('.cin-skip');
  const skipTextEl = skipBtn.querySelector('span');
  const progEl = root.querySelector('.cin-prog');

  let active = false;
  let currentSkip = onSkip || null;

  function triggerSkip() {
    if (!active) return;
    const cb = currentSkip;
    cb?.();
  }

  /**
   * Captura Espacio y Escape antes que el controlador del jugador para que pulsar Espacio durante la intro solo
   * salte la cinemática y no lance al jugador del avión en el mismo fotograma.
   * @param {KeyboardEvent} e
   */
  function onKeyDown(e) {
    if (!active) return;
    if (e.code === 'Space' || e.code === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      triggerSkip();
    }
  }

  skipBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerSkip();
  });

  return {
    get active() {
      return active;
    },
    /**
     * Muestra la capa cinematográfica.
     * @param {{ kicker?: string, title?: string, subtitle?: string, skipLabel?: string, accent?: 'gold'|'cyan'|'red', onSkip?: () => void }} [opts]
     */
    show(opts = {}) {
      if (typeof opts.onSkip === 'function') currentSkip = opts.onSkip;
      else if (onSkip) currentSkip = onSkip;
      root.style.setProperty('--cin-accent', ACCENTS[opts.accent] || ACCENTS.gold);
      this.setCaption(opts);
      skipTextEl.textContent = opts.skipLabel || 'SALTAR';
      progEl.style.width = '0%';
      if (!active) {
        active = true;
        document.body.classList.add('cinematic-on');
        root.classList.add('on');
        window.addEventListener('keydown', onKeyDown, true);
      }
    },
    /**
     * Actualiza los textos de la placa sin reiniciar la transición.
     * @param {{ kicker?: string, title?: string, subtitle?: string }} [opts]
     */
    setCaption({ kicker, title, subtitle } = {}) {
      if (kicker !== undefined) kickerEl.textContent = kicker;
      if (title !== undefined) titleEl.textContent = title;
      if (subtitle !== undefined) {
        subEl.textContent = subtitle;
        subEl.style.display = subtitle ? '' : 'none';
      }
    },
    /** Progreso normalizado (0..1) de la barra inferior. */
    setProgress(u) {
      if (!active) return;
      const pct = Math.max(0, Math.min(1, Number(u) || 0)) * 100;
      progEl.style.width = `${pct.toFixed(2)}%`;
    },
    hide() {
      if (!active) return;
      active = false;
      currentSkip = onSkip || null;
      root.classList.remove('on');
      document.body.classList.remove('cinematic-on');
      window.removeEventListener('keydown', onKeyDown, true);
    },
    dispose() {
      this.hide();
      root.remove();
      style.remove();
    }
  };
}
