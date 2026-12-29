// client/js/ui/backpackPanel.js
// La mochila: una rueda de ocho sectores (ui/backpackModel.js buildWheel) con todo lo que se usa. Se abre y se cierra
// con su tecla (I, reasignable); Esc o un clic fuera la cierran sin hacer nada. Suelta el ratón mientras está abierta.
//   - Apuntar: mover el ratón hacia un sector, o su número (1–8).
//   - Varias cosas en un sector: la rueda del ratón (o las flechas del centro) pasa a la siguiente.
//   - Confirmar: clic, Enter o el mismo número otra vez. El arma pasa a la mano, la cura se usa, etc.
// El centro dice qué está apuntado: nombre, cantidad y qué hace (daño, curación, efecto).
import { iconSvg } from './icons.js';
import { wheelSectorAt } from './backpackModel.js';

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Medidas de la rueda en su propio marco (el SVG va de 0 a SIZE; en pantalla se escala). */
const SIZE = 560;
const C = SIZE / 2;
const R_OUT = 270;
const R_IN = 108;
const R_LABEL = 192;

const CSS = `
#backpack-panel { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  z-index: 66; background: rgba(2, 6, 23, 0.5); font-family: inherit; color: #e5e7eb; user-select: none; }
#backpack-panel.hidden { display: none; }
#backpack-panel .bw-wheel { position: relative; width: min(${SIZE}px, 92vw, 74vh); aspect-ratio: 1; }
#backpack-panel .bw-wheel > svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
#backpack-panel .bw-sec { fill: rgba(15, 23, 42, 0.9); stroke: rgba(148, 163, 184, 0.45); stroke-width: 2; cursor: pointer; }
#backpack-panel .bw-sec.bw-empty { fill: rgba(15, 23, 42, 0.6); cursor: default; }
#backpack-panel .bw-sec.bw-on { fill: rgba(250, 204, 21, 0.3); stroke: #facc15; stroke-width: 3; }
#backpack-panel .bw-sec.bw-held { stroke: rgba(250, 204, 21, 0.7); }
#backpack-panel .bw-core { fill: rgba(2, 6, 23, 0.92); stroke: rgba(148, 163, 184, 0.45); stroke-width: 2; }
#backpack-panel .bw-lab { position: absolute; width: 23%; transform: translate(-50%, -50%); display: flex; flex-direction: column;
  align-items: center; gap: 1px; text-align: center; pointer-events: none; font-size: clamp(9px, 1.5vmin, 12.5px); line-height: 1.15; }
#backpack-panel .bw-lab.bw-empty { opacity: 0.4; }
#backpack-panel .bw-lab .ico { width: 1.7em; height: 1.7em; flex: none; color: var(--c, #e2e8f0); }
#backpack-panel .bw-key { font-weight: 900; font-size: 0.85em; padding: 0 0.45em; border-radius: 4px; background: rgba(255, 255, 255, 0.16); }
#backpack-panel .bw-lab b { font-weight: 800; max-width: 100%; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
#backpack-panel .bw-lab small { color: #cbd5e1; font-size: 0.9em; font-variant-numeric: tabular-nums; white-space: nowrap; }
#backpack-panel .bw-more { color: #facc15; font-weight: 800; }
#backpack-panel .bw-center { position: absolute; left: 50%; top: 50%; width: 35%; transform: translate(-50%, -50%); display: flex;
  flex-direction: column; align-items: center; gap: 0.25em; text-align: center; font-size: clamp(9.5px, 1.6vmin, 13px); line-height: 1.2; }
#backpack-panel .bw-center h3 { margin: 0; font-size: 0.8em; letter-spacing: 0.08em; text-transform: uppercase; color: #94a3b8; }
#backpack-panel .bw-center b { font-size: 1.15em; font-weight: 900; color: var(--c, #fef9c3); }
#backpack-panel .bw-center .bw-detail { color: #e2e8f0; }
#backpack-panel .bw-center .bw-use { color: #facc15; font-weight: 800; font-size: 0.9em; }
#backpack-panel .bw-center .bw-muted { color: #94a3b8; }
#backpack-panel .bw-nav { display: flex; align-items: center; gap: 0.5em; color: #cbd5e1; font-size: 0.9em; }
#backpack-panel .bw-nav button { width: 1.9em; height: 1.9em; border-radius: 50%; border: 1px solid rgba(250, 204, 21, 0.6); cursor: pointer;
  background: rgba(250, 204, 21, 0.14); color: #fde047; font: inherit; font-weight: 900; line-height: 1; padding: 0; }
#backpack-panel .bw-foot { max-width: 92vw; text-align: center; font-size: 12px; color: #cbd5e1; text-shadow: 0 1px 3px #000; }
#backpack-panel .bw-help { font-size: 11px; color: #94a3b8; text-shadow: 0 1px 3px #000; text-align: center; max-width: 92vw; }
`;

/** Trazo de un sector de corona entre dos ángulos (0 arriba, sentido del reloj; radianes). */
function wedgePath(a0, a1) {
  const pt = (r, a) => `${(C + Math.sin(a) * r).toFixed(1)} ${(C - Math.cos(a) * r).toFixed(1)}`;
  return `M${pt(R_OUT, a0)} A${R_OUT} ${R_OUT} 0 0 1 ${pt(R_OUT, a1)} L${pt(R_IN, a1)} A${R_IN} ${R_IN} 0 0 0 ${pt(R_IN, a0)} Z`;
}

/**
 * @param {{ getSectors: () => import('./backpackModel.js').WheelSector[], getFootnote?: () => string,
 *   onAction: (action: { type: string, id?: string }) => void, keyLabel?: () => string, onOpen?: () => void, onClose?: () => void }} deps
 */
export function createBackpackPanel({ getSectors, getFootnote = () => '', onAction, keyLabel = () => 'I', onOpen, onClose }) {
  if (!document.getElementById('backpack-panel-style')) {
    const style = document.createElement('style');
    style.id = 'backpack-panel-style';
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  const el = document.createElement('div');
  el.id = 'backpack-panel';
  el.className = 'hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Mochila');
  document.body.appendChild(el);

  let open = false;
  let timer = 0;
  let lastSig = '';
  /** Sector apuntado (-1: ninguno). */
  let sel = -1;
  /** @type {import('./backpackModel.js').WheelSector[]} */
  let sectors = [];
  /** Opción elegida a mano en cada sector (id del sector → id de la opción): sobrevive a los redibujados. */
  const picked = new Map();

  /** Opción que muestra un sector: la elegida con la rueda si sigue ahí; si no, la de entrada. */
  function optionIndex(s) {
    const i = s.options.findIndex((o) => o.id === picked.get(s.id));
    return i >= 0 ? i : Math.min(s.index, Math.max(0, s.options.length - 1));
  }

  function centerHtml() {
    const s = sectors[sel];
    if (!s) {
      return `<h3>Mochila</h3><span class="bw-muted">Apunta con el ratón o pulsa un número</span>`;
    }
    if (!s.options.length) return `<h3>${s.key} · ${escapeHtml(s.title)}</h3><span class="bw-muted">${escapeHtml(s.emptyText)}</span>`;
    const i = optionIndex(s);
    const o = s.options[i];
    const nav =
      s.options.length > 1
        ? `<div class="bw-nav"><button type="button" data-step="-1" aria-label="Anterior">‹</button><span>${i + 1} de ${s.options.length} · rueda del ratón</span><button type="button" data-step="1" aria-label="Siguiente">›</button></div>`
        : '';
    return (
      `<h3>${s.key} · ${escapeHtml(s.title)}</h3><b${o.color ? ` style="--c:${escapeHtml(o.color)}"` : ''}>${escapeHtml(o.label)}${o.count ? ` · ${escapeHtml(o.count)}` : ''}</b>` +
      `<span class="bw-detail">${escapeHtml(o.detail)}</span>${nav}<span class="bw-use">Clic: ${escapeHtml(o.use)}</span>`
    );
  }

  /** Redibuja la rueda (solo si cambió algo: se llama varias veces por segundo mientras está abierta). */
  function render(force = false) {
    sectors = getSectors();
    const foot = getFootnote();
    const sig = JSON.stringify([sectors, foot, sel, [...picked]]);
    if (!force && sig === lastSig) return;
    lastSig = sig;
    const n = sectors.length;
    const step = (Math.PI * 2) / n;
    let paths = '';
    let labels = '';
    sectors.forEach((s, k) => {
      const mid = k * step;
      const empty = s.options.length === 0;
      const i = optionIndex(s);
      const o = s.options[i];
      paths += `<path class="bw-sec${empty ? ' bw-empty' : ''}${k === sel ? ' bw-on' : ''}" data-k="${k}" d="${wedgePath(mid - step / 2, mid + step / 2)}"/>`;
      const x = 50 + (Math.sin(mid) * R_LABEL * 100) / SIZE;
      const y = 50 - (Math.cos(mid) * R_LABEL * 100) / SIZE;
      const more = s.options.length > 1 ? ` <span class="bw-more">+${s.options.length - 1}</span>` : '';
      labels +=
        `<div class="bw-lab${empty ? ' bw-empty' : ''}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%${o?.color ? `;--c:${escapeHtml(o.color)}` : ''}">` +
        `<span class="bw-key">${s.key}</span>${iconSvg(s.icon) || ''}<b>${escapeHtml(o ? o.label : s.title)}</b>` +
        `<small>${o ? escapeHtml(o.count || s.title) + more : 'vacío'}</small></div>`;
    });
    el.innerHTML =
      `<div class="bw-wheel"><svg viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true">${paths}<circle class="bw-core" cx="${C}" cy="${C}" r="${R_IN - 6}"/></svg>` +
      `${labels}<div class="bw-center">${centerHtml()}</div></div>` +
      `<div class="bw-foot">${escapeHtml(foot)}</div>` +
      `<div class="bw-help">Ratón o número: apuntar · rueda del ratón: cambiar · clic, Enter o el mismo número: usar · ${escapeHtml(keyLabel())} / Esc: cerrar</div>`;
  }

  /** Sector bajo un punto de la pantalla (-1 en el centro; -2 fuera de la rueda). */
  function sectorAtPoint(clientX, clientY) {
    const wheel = el.querySelector('.bw-wheel');
    if (!wheel) return -2;
    const rect = wheel.getBoundingClientRect();
    const scale = rect.width / SIZE;
    const dx = (clientX - rect.left - rect.width / 2) / scale;
    const dy = (clientY - rect.top - rect.height / 2) / scale;
    if (Math.hypot(dx, dy) > R_OUT + 14) return -2;
    return wheelSectorAt(dx, dy, sectors.length, R_IN - 6);
  }

  function point(k) {
    if (k === sel) return;
    sel = k;
    render();
  }

  /** Pasa a la opción siguiente (o anterior) del sector apuntado. */
  function cycle(dir) {
    const s = sectors[sel];
    if (!s || s.options.length < 2) return;
    const i = (optionIndex(s) + dir + s.options.length) % s.options.length;
    picked.set(s.id, s.options[i].id);
    render();
  }

  /** Usa lo apuntado y cierra. */
  function confirm() {
    const s = sectors[sel];
    const o = s?.options[optionIndex(s)];
    if (!o?.action) return;
    const action = o.action;
    api.close();
    onAction(action);
  }

  el.addEventListener('mousemove', (ev) => {
    const k = sectorAtPoint(ev.clientX, ev.clientY);
    // En el centro (flechas) o fuera, lo apuntado se queda como estaba
    if (k >= 0) point(k);
  });

  el.addEventListener('click', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    const stepBtn = /** @type {HTMLElement | null} */ (target.closest('[data-step]'));
    if (stepBtn) {
      cycle(Number(stepBtn.dataset.step));
      return;
    }
    const k = sectorAtPoint(ev.clientX, ev.clientY);
    if (k === -2) {
      api.close();
      return;
    }
    if (k < 0) return;
    // En pantalla táctil no hay «apuntar»: el primer toque apunta y el segundo usa
    if (k !== sel) {
      point(k);
      return;
    }
    confirm();
  });

  el.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      cycle(ev.deltaY > 0 ? 1 : -1);
    },
    { passive: false }
  );

  // En captura: con la rueda abierta los números, Enter y Esc son suyos (no cambian de arma ni abren la pausa)
  window.addEventListener(
    'keydown',
    (e) => {
      if (!open) return;
      const digit = /^(Digit|Numpad)([1-9])$/.exec(e.code);
      if (e.code === 'Escape') {
        if (!e.repeat) api.close();
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        if (!e.repeat) confirm();
      } else if (digit) {
        const k = Number(digit[2]) - 1;
        if (!e.repeat && k < sectors.length) {
          if (k === sel) confirm();
          else point(k);
        }
      } else {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    { capture: true }
  );

  const api = {
    open() {
      if (open) return;
      open = true;
      sel = -1;
      picked.clear();
      render(true);
      el.classList.remove('hidden');
      timer = window.setInterval(() => render(), 200);
      onOpen?.();
    },
    close() {
      if (!open) return;
      open = false;
      window.clearInterval(timer);
      el.classList.add('hidden');
      el.innerHTML = '';
      lastSig = '';
      onClose?.();
    },
    toggle() {
      if (open) api.close();
      else api.open();
    },
    isOpen: () => open
  };
  return api;
}
