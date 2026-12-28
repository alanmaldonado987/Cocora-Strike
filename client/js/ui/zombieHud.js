// client/js/ui/zombieHud.js
// HUD del Modo Zombie (server/room/zombies.js): la ronda en números romanos abajo a la izquierda, los puntos propios
// con las ganancias que suben y se apagan (+10, +60, +100), los zombis que faltan, el aviso de cambio de ronda y el de
// compra (barreras y armas de pared).
// Arma su propio DOM dentro de #hud; los estilos están en hud.css (.zh-*).

import { romanNumeral } from '/shared/zombieMode.js';

const GAIN_MS = 1100;
const BANNER_MS = 3200;

/**
 * @param {{ getSelfId: () => string | null }} deps
 */
export function createZombieHud({ getSelfId }) {
  const root = document.createElement('div');
  root.className = 'zh-root hidden';
  root.innerHTML =
    '<div class="zh-banner hidden"><span class="zh-banner-kicker"></span><span class="zh-banner-title"></span></div>' +
    '<div class="zh-boss hidden"><span class="zh-boss-name"></span><div class="zh-boss-track"><div class="zh-boss-fill"></div></div></div>' +
    '<div class="zh-prompt hidden"></div>' +
    '<div class="zh-corner"><div class="zh-points"><span class="zh-points-value">0</span><div class="zh-gains"></div></div>' +
    '<div class="zh-effects"></div><div class="zh-perks"></div><div class="zh-left"><span class="zh-left-value"></span></div><div class="zh-round">I</div></div>';
  (document.getElementById('hud') || document.body).appendChild(root);
  const el = (c) => root.querySelector(c);
  const roundEl = el('.zh-round');
  const pointsEl = el('.zh-points-value');
  const gainsEl = el('.zh-gains');
  const leftEl = el('.zh-left-value');
  const banner = el('.zh-banner');
  const promptEl = el('.zh-prompt');
  let promptText = '';
  let myPoints = 0;
  let playerCount = 1;
  let active = false;
  let bannerTimer = 0;
  let shownRound = -1;

  function showBanner(kicker, title, ms = BANNER_MS) {
    el('.zh-banner-kicker').textContent = kicker;
    el('.zh-banner-title').textContent = title;
    banner.classList.remove('hidden');
    // Reinicia la animación de entrada
    banner.classList.remove('zh-in');
    void banner.offsetWidth;
    banner.classList.add('zh-in');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => banner.classList.add('hidden'), ms);
  }

  /** La barra del jefe de la ronda: { name, hp, maxHp }, o null para quitarla. */
  function boss(data) {
    const box = el('.zh-boss');
    box.classList.toggle('hidden', !data || !(data.hp > 0));
    if (!data) return;
    if (data.name) el('.zh-boss-name').textContent = data.name;
    el('.zh-boss-fill').style.width = `${Math.max(0, Math.min(1, data.hp / (data.maxHp || 1))) * 100}%`;
  }

  function setRound(round) {
    if (round === shownRound) return;
    shownRound = round;
    roundEl.textContent = round > 0 ? romanNumeral(round) : '';
    roundEl.classList.remove('zh-pulse');
    void roundEl.offsetWidth;
    roundEl.classList.add('zh-pulse');
  }

  /** Resumen del servidor: ronda, cuántos faltan y los puntos de cada uno. */
  function state(data) {
    if (!data) return;
    if (!active) start(data);
    setRound(data.round);
    leftEl.textContent = data.state === 'fighting' ? `Zombis: ${data.remaining}` : '';
    playerCount = Math.max(1, Object.keys(data.points || {}).length);
    const mine = data.points?.[getSelfId()];
    if (Number.isFinite(mine)) {
      myPoints = mine;
      pointsEl.textContent = String(mine);
    }
  }

  // Potenciadores que duran (Tiro Mortal, Puntos Dobles): nombre y segundos que quedan
  /** @type {Map<string, { name: string, until: number }>} */
  const effects = new Map();
  let effectsTimer = 0;
  function drawEffects() {
    const box = el('.zh-effects');
    const now = performance.now();
    box.textContent = '';
    for (const [id, e] of effects) {
      if (now >= e.until) {
        effects.delete(id);
        continue;
      }
      const chip = document.createElement('span');
      chip.className = 'zh-effect';
      chip.textContent = `${e.name} ${Math.ceil((e.until - now) / 1000)}`;
      box.appendChild(chip);
    }
    if (!effects.size) {
      clearInterval(effectsTimer);
      effectsTimer = 0;
    }
  }
  /** Empieza (o pone al día) un potenciador que dura `ms`; con 0 lo quita. */
  function effect(id, name, ms) {
    if (ms > 0) effects.set(id, { name, until: performance.now() + ms });
    else effects.delete(id);
    if (effects.size && !effectsTimer) effectsTimer = setInterval(drawEffects, 250);
    drawEffects();
  }

  /** Ventajas que tiene el jugador: una etiqueta por cada una. @param {string[]} names */
  function perks(names) {
    const box = el('.zh-perks');
    box.textContent = '';
    for (const n of names) {
      const chip = document.createElement('span');
      chip.className = 'zh-perk';
      chip.textContent = n;
      box.appendChild(chip);
    }
  }

  /** Aviso de compra junto a una barrera o un arma de pared (null lo quita). `short`: no alcanzan los puntos. */
  function prompt(text, short = false) {
    const t = text || '';
    promptEl.classList.toggle('zh-short', Boolean(short));
    if (t === promptText) return;
    promptText = t;
    promptEl.textContent = t;
    promptEl.classList.toggle('hidden', !t);
  }

  function start(data) {
    active = true;
    shownRound = -1;
    gainsEl.textContent = '';
    perks([]);
    effects.clear();
    drawEffects();
    root.classList.remove('hidden');
    document.body.classList.add('zombie-mode');
    if (data) state(data);
    if (!data || data.round === 0) showBanner('Modo Zombie', 'Sobrevive', 4500);
  }

  function hide() {
    active = false;
    clearTimeout(bannerTimer);
    banner.classList.add('hidden');
    boss(null);
    root.classList.add('hidden');
    prompt(null);
    document.body.classList.remove('zombie-mode');
  }

  /** Cambio de ronda: empieza una ({ round, total }) o se acabó ({ round, cleared, nextInMs }). */
  function round(data) {
    if (!active) return;
    if (data.cleared) showBanner(`Ronda ${romanNumeral(data.round)} superada`, 'Prepárate', data.nextInMs || BANNER_MS);
    else {
      setRound(data.round);
      showBanner('Ronda', romanNumeral(data.round));
    }
  }

  /** Puntos propios: el total y la ganancia (o el gasto) que sube y se apaga. */
  function points(data) {
    if (!active) return;
    myPoints = data.points;
    pointsEl.textContent = String(data.points);
    if (!data.gain) return;
    const g = document.createElement('span');
    g.className = `zh-gain${data.gain < 0 ? ' zh-spend' : data.reason === 'head' || data.reason === 'melee' ? ' zh-big' : ''}`;
    g.textContent = `${data.gain > 0 ? '+' : ''}${data.gain}`;
    // Cada una sale un poco corrida, como una ráfaga de números
    g.style.setProperty('--zh-dx', `${Math.round((Math.random() - 0.5) * 46)}px`);
    gainsEl.appendChild(g);
    while (gainsEl.childElementCount > 8) gainsEl.firstElementChild.remove();
    setTimeout(() => g.remove(), GAIN_MS);
  }

  return { start, hide, state, round, points, prompt, perks, effect, boss, announce: showBanner, getPoints: () => myPoints, getPlayerCount: () => playerCount, isActive: () => active };
}
