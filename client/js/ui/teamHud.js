// client/js/ui/teamHud.js
// Interfaz del modo Equipos en partida: marcador de rondas arriba (con quién sigue en pie en cada bando), avisos de
// inicio y fin de ronda, el nombre de cada aliado sobre su cabeza y, sobre el cuerpo de un aliado caído, la marca
// para revivirlo (mantener E cerca) con su barra de progreso.

import * as THREE from 'three';
import { TEAMS, isTeamId } from '/shared/teamMode.js';
import { escapeHtml } from './elements.js';
import { keyHint } from '../core/settings.js';
import { formatCountdown, resurgenceBanner, boundsWarningDistance } from './resurgenceText.js';
import { ctfFlagBanner, ctfFlagLabel } from './ctfText.js';
import { gunGameLadderText } from './gunGameText.js';
import { WEAPON_SVG_PATHS } from './hud.js';

/** Modo Resurgimiento: aviso a esta distancia (m) del borde del escenario (shared/resurgenceMode.js BOUNDS_WARN_M). */
const BOUNDS_WARN_M = 5;

/**
 * Distancia (m) a la que se ofrece revivir: menos que la del servidor (2,6 m, que deja margen a la latencia) para que
 * la mano de quien reanima llegue al pecho del caído (a ~0.25 m de su raíz) con el cuerpo acercado como mucho
 * REVIVE_SHIFT_MAX (shared/revive.js; el servidor mueve igual la caja de impacto): llega hasta ~1.87 m de la raíz al
 * pecho (medido en el arnés, reviveTpSeq). Antes era 2,3 m y desde ahí se quedaba de rodillas sin tocarlo.
 */
export const CLIENT_REVIVE_RANGE = 1.6;
const ALLY_TAG_MAX_DIST = 140;

const _v = new THREE.Vector3();

/**
 * @param {{ camera: THREE.Camera, getSelfId: () => string|null, localPlayer: object, net: object,
 *   getPlayers: () => Record<string, any> }} deps
 */
export function createTeamHud({ camera, getSelfId, localPlayer, net, getPlayers, getMap = () => null, getFlagPosition = () => null }) {
  const root = document.createElement('div');
  root.className = 'tm-hud hidden';
  root.innerHTML = `
    <div class="tm-score">
      <div class="tm-side" data-team="A"><span class="tm-side-name"></span><span class="tm-side-pips"></span></div>
      <div class="tm-score-mid"><span class="tm-score-num" data-team="A">0</span><span class="tm-score-sep">–</span><span class="tm-score-num" data-team="B">0</span></div>
      <div class="tm-side" data-team="B"><span class="tm-side-name"></span><span class="tm-side-pips"></span></div>
      <div class="tm-clock hidden"></div>
    </div>
    <div class="tm-banner hidden"></div>
    <div class="tm-gg hidden">
      <div class="tm-gg-row">
        <div class="tm-gg-cur">
          <svg viewBox="0 0 120 38" aria-hidden="true"><path /></svg>
          <div><small></small><strong></strong></div>
        </div>
        <div class="tm-gg-next">
          <small></small>
          <svg viewBox="0 0 120 38" aria-hidden="true"><path /></svg>
          <span></span>
        </div>
      </div>
      <div class="tm-gg-bar"></div>
    </div>
    <div class="tm-bounds hidden">¡Vuelve al pueblo! Te sales del área de combate</div>
    <div class="tm-downed hidden"><strong>ABATIDO</strong><b></b><span>Arrástrate hacia un compañero para que te reviva</span></div>
    <div class="tm-revive-bar hidden"><span class="tm-revive-text"></span><span class="tm-revive-track"><i></i></span></div>
    <div class="tm-markers"></div>`;
  document.body.appendChild(root);
  const banner = root.querySelector('.tm-banner');
  const markersEl = root.querySelector('.tm-markers');
  const reviveBar = root.querySelector('.tm-revive-bar');
  const reviveText = root.querySelector('.tm-revive-text');
  const reviveFill = root.querySelector('.tm-revive-track i');
  const clockEl = root.querySelector('.tm-clock');
  const boundsEl = root.querySelector('.tm-bounds');
  const downedEl = root.querySelector('.tm-downed');
  const downedTime = downedEl.querySelector('b');
  const ggEl = root.querySelector('.tm-gg');
  const ggCurIcon = ggEl.querySelector('.tm-gg-cur path');
  const ggStep = ggEl.querySelector('.tm-gg-cur small');
  const ggCurrent = ggEl.querySelector('.tm-gg-cur strong');
  const ggNextLabel = ggEl.querySelector('.tm-gg-next small');
  const ggNextIcon = ggEl.querySelector('.tm-gg-next path');
  const ggNext = ggEl.querySelector('.tm-gg-next span');
  const ggBar = ggEl.querySelector('.tm-gg-bar');
  /** Carrera de armas: último nivel propio mostrado (-1: ninguno), para el destello al subir. */
  let ggShownLevel = -1;
  const pipsEl = { A: root.querySelector('[data-team="A"] .tm-side-pips'), B: root.querySelector('[data-team="B"] .tm-side-pips') };
  const scoreEl = { A: root.querySelector('.tm-score-num[data-team="A"]'), B: root.querySelector('.tm-score-num[data-team="B"]') };
  for (const t of ['A', 'B']) {
    const side = root.querySelector(`.tm-side[data-team="${t}"]`);
    side.style.setProperty('--tm-c', TEAMS[t].color);
    side.querySelector('.tm-side-name').textContent = TEAMS[t].label;
    scoreEl[t].style.color = TEAMS[t].color;
  }

  let active = false;
  let info = null; // resumen de la partida (GAME_STARTED.teams)
  let bannerTimer = 0;
  /** Revividas en curso: targetId -> { reviverId, start, ms } */
  const revives = new Map();
  /** Marcadores en pantalla reutilizados por id de jugador */
  const markers = new Map();
  let lastPipsKey = '';
  /** Hora local (performance.now) en que acaba la ronda, o 0 si no tiene límite */
  let roundEndsLocal = 0;
  /** Modo Resurgimiento: hora local de cada reaparición pendiente (id -> performance.now) */
  const respawnLocal = new Map();
  const isCtf = () => info?.kind === 'ctf';
  // Captura la bandera lleva el marcador, el reloj y las reapariciones del Resurgimiento
  const isResurgence = () => info?.kind === 'resurgence' || isCtf();
  const isGunGame = () => info?.kind === 'gungame';
  /** Modos con reaparición (cuenta atrás en lugar de revivir, aviso de borde del escenario). */
  const respawns = () => isResurgence() || isGunGame();

  function showBanner(html, ms = 2600, cls = '') {
    banner.innerHTML = html;
    banner.className = `tm-banner ${cls}`;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => banner.classList.add('hidden'), ms);
  }

  /** Carrera de armas: el arma que llevas y la que toca después (info.order y info.levels, del servidor). */
  function renderGunGameLadder() {
    const level = info?.levels?.[getSelfId()] ?? 0;
    const text = isGunGame() ? gunGameLadderText(info.order, level) : null;
    ggEl.classList.toggle('hidden', !text);
    if (!text) return;
    ggCurIcon.setAttribute('d', WEAPON_SVG_PATHS[text.currentId] || WEAPON_SVG_PATHS.fists);
    ggStep.textContent = `Arma ${text.step}`;
    ggCurrent.textContent = text.current;
    ggNextLabel.textContent = text.final ? 'Última arma' : 'Siguiente';
    ggNextIcon.setAttribute('d', text.nextId ? WEAPON_SVG_PATHS[text.nextId] || WEAPON_SVG_PATHS.fists : '');
    ggNext.textContent = text.next;
    ggEl.classList.toggle('tm-gg-final', text.final);
    // Avance: un segmento por arma (el último, el machete, en dorado)
    if (ggBar.childElementCount !== text.total) ggBar.innerHTML = '<i></i>'.repeat(text.total);
    for (let i = 0; i < text.total; i++) ggBar.children[i].className = i < text.level ? 'done' : i === text.level ? 'cur' : '';
    if (ggShownLevel >= 0 && level > ggShownLevel) {
      // Destello al subir: se reinicia la animación quitando la clase y forzando el estilo
      ggEl.classList.remove('tm-gg-up');
      void ggEl.offsetWidth;
      ggEl.classList.add('tm-gg-up');
    }
    ggShownLevel = level;
  }

  function myTeam() {
    const me = getPlayers()?.[getSelfId()];
    return isTeamId(me?.team) ? me.team : null;
  }

  /** Nueva ronda (GAME_STARTED con teams). */
  function start(teams) {
    info = teams;
    active = true;
    revives.clear();
    roundEndsLocal = teams.roundTimeLeftMs > 0 ? performance.now() + teams.roundTimeLeftMs : 0;
    clockEl.classList.toggle('hidden', !roundEndsLocal);
    root.classList.remove('hidden');
    root.classList.toggle('tm-resurgence', isResurgence());
    root.classList.toggle('tm-gungame', isGunGame());
    scoreEl.A.textContent = String(teams.score.A);
    scoreEl.B.textContent = String(teams.score.B);
    respawnLocal.clear();
    ggShownLevel = -1;
    renderGunGameLadder();
    if (isGunGame()) {
      for (const [id, ms] of Object.entries(teams.respawnAt || {})) respawnLocal.set(id, performance.now() + ms);
      // Solo el nombre del modo: el arma propia y la siguiente van en su recuadro (renderGunGameLadder)
      setTimeout(() => {
        showBanner(
          '<small>Todos contra todos</small><strong>CARRERA DE ARMAS</strong>',
          3000,
          'tm-banner-start'
        );
      }, 120);
      return;
    }
    if (isCtf()) {
      for (const [id, ms] of Object.entries(teams.respawnAt || {})) respawnLocal.set(id, performance.now() + ms);
      setTimeout(() => {
        const t = myTeam();
        const mine = t ? `<span style="color:${TEAMS[t].color}">Escuadra ${TEAMS[t].label}</span>` : '';
        const toWin = teams.config.capturesToWin;
        showBanner(
          `<small>${toWin === 1 ? 'Gana la primera captura' : `Primero a ${toWin} capturas`}</small><strong>CAPTURA LA BANDERA</strong>${mine ? `<em>Juegas en la ${mine}</em>` : ''}`,
          3400,
          'tm-banner-start'
        );
      }, 120);
      return;
    }
    if (isResurgence()) {
      for (const [id, ms] of Object.entries(teams.respawnAt || {})) respawnLocal.set(id, performance.now() + ms);
      setTimeout(() => {
        const t = myTeam();
        const mine = t ? `<span style="color:${TEAMS[t].color}">Escuadra ${TEAMS[t].label}</span>` : '';
        showBanner(
          `<small>Reaparece hasta que acabe el tiempo</small><strong>RESURGIMIENTO</strong>${mine ? `<em>Juegas en la ${mine}</em>` : ''}`,
          3200,
          'tm-banner-start'
        );
      }, 120);
      return;
    }
    const toWin = teams.config.roundsToWin;
    const matchPoint = teams.score.A === toWin - 1 || teams.score.B === toWin - 1;
    setTimeout(() => {
      const t = myTeam();
      const mine = t ? `<span style="color:${TEAMS[t].color}">Equipo ${TEAMS[t].label}</span>` : '';
      showBanner(
        `<small>${matchPoint && toWin > 1 ? 'Punto de partida' : `Primero a ${toWin}`}</small><strong>RONDA ${teams.round}</strong>${mine ? `<em>Juegas en el ${mine}</em>` : ''}`,
        3200,
        'tm-banner-start'
      );
    }, 120);
  }

  function hide() {
    active = false;
    info = null;
    revives.clear();
    root.classList.add('hidden');
    banner.classList.add('hidden');
    reviveBar.classList.add('hidden');
    boundsEl.classList.add('hidden');
    ggEl.classList.add('hidden');
    ggShownLevel = -1;
    respawnLocal.clear();
    downedEl.classList.add('hidden');
    document.body.classList.remove('is-downed');
    for (const m of markers.values()) m.remove();
    markers.clear();
  }

  /** Fin de una ronda (TEAM_ROUND_OVER). */
  function roundOver(data) {
    if (!info) return;
    info.score = data.score;
    scoreEl.A.textContent = String(data.score.A);
    scoreEl.B.textContent = String(data.score.B);
    revives.clear();
    const t = myTeam();
    const won = data.winner && data.winner === t;
    const reason = data.reason === 'time' ? 'Se acabó el tiempo' : 'Equipo eliminado';
    const head = data.winner
      ? `<strong style="color:${TEAMS[data.winner].color}">${won ? '¡RONDA GANADA!' : t ? 'RONDA PERDIDA' : `RONDA PARA ${escapeHtml(data.winnerLabel).toUpperCase()}`}</strong>`
      : '<strong>EMPATE</strong>';
    const next = data.matchOver ? 'Fin de la partida' : `Siguiente ronda en ${Math.round(data.nextInMs / 1000)} s`;
    showBanner(
      `<small>${reason} · Ronda ${data.round}</small>${head}<em><b style="color:${TEAMS.A.color}">${data.score.A}</b> – <b style="color:${TEAMS.B.color}">${data.score.B}</b> · ${next}</em>`,
      data.nextInMs - 300,
      won ? 'tm-banner-win' : data.winner ? 'tm-banner-lose' : ''
    );
  }

  /** Modo Resurgimiento: marcador, muertes, reloj y reapariciones pendientes (RESURGENCE_STATE). */
  function resurgenceState(data) {
    if (!isResurgence()) return;
    const before = info.score;
    info = { ...info, ...data };
    scoreEl.A.textContent = String(data.score.A);
    scoreEl.B.textContent = String(data.score.B);
    roundEndsLocal = data.roundTimeLeftMs > 0 ? performance.now() + data.roundTimeLeftMs : roundEndsLocal;
    respawnLocal.clear();
    for (const [id, ms] of Object.entries(data.respawnAt || {})) respawnLocal.set(id, performance.now() + ms);
    // Aviso corto cuando cambia quién va adelante (en Captura la bandera ya avisa cada captura)
    const lead = (s) => Math.sign(s.A - s.B);
    if (!isCtf() && before && lead(before) !== lead(data.score)) showBanner(`<strong>${escapeHtml(resurgenceBanner(data.score, myTeam()))}</strong>`, 1800);
  }

  /** Captura la bandera: a una bandera la tomaron, la soltaron, la devolvieron o la entregaron (CTF_FLAG). */
  function ctfFlag(data) {
    if (!isCtf()) return;
    const { text, tone } = ctfFlagBanner(data, myTeam(), getSelfId());
    showBanner(`<strong style="color:${TEAMS[data.flag]?.color || '#fff'}">${escapeHtml(text)}</strong>`, 2400, tone === 'good' ? 'tm-banner-win' : tone === 'bad' ? 'tm-banner-lose' : '');
  }

  /** Carrera de armas: niveles, reloj y reapariciones pendientes (GUN_GAME_STATE; tras cada baja). */
  function gunGameState(data) {
    if (!isGunGame()) return;
    info = { ...info, ...data };
    roundEndsLocal = data.roundTimeLeftMs > 0 ? performance.now() + data.roundTimeLeftMs : roundEndsLocal;
    respawnLocal.clear();
    for (const [id, ms] of Object.entries(data.respawnAt || {})) respawnLocal.set(id, performance.now() + ms);
    renderGunGameLadder();
  }

  /** Modo Resurgimiento: alguien volvió a la partida (RESURGENCE_RESPAWN). */
  function respawned(data) {
    respawnLocal.delete(data.playerId);
  }

  function reviveState(data) {
    if (data.active) revives.set(data.targetId, { reviverId: data.reviverId, start: performance.now(), ms: data.ms });
    else if (revives.get(data.targetId)?.reviverId === data.reviverId) revives.delete(data.targetId);
  }

  function revived(data) {
    revives.delete(data.playerId);
  }

  /** Aliado caído más cercano a menos de CLIENT_REVIVE_RANGE (para mantener E), o null. */
  function nearestRevivable() {
    if (!active || !info?.config.revive || !localPlayer.alive || localPlayer.downed) return null;
    const players = getPlayers() || {};
    const t = myTeam();
    let best = null;
    let bestD = CLIENT_REVIVE_RANGE;
    for (const p of Object.values(players)) {
      if (!p || !p.alive || !p.downed || p.team !== t || p.id === getSelfId()) continue;
      const d = Math.hypot(p.x - localPlayer.x, p.z - localPlayer.z);
      if (d < bestD && Math.abs(p.y - localPlayer.y) < 2.5) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  function marker(id) {
    let el = markers.get(id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'tm-marker';
      markersEl.appendChild(el);
      markers.set(id, el);
    }
    return el;
  }

  /** Pone un marcador en la posición 3D (devuelve false si queda detrás de la cámara). */
  function place(el, x, y, z) {
    _v.set(x, y, z).project(camera);
    if (_v.z > 1 || _v.z < -1) return false;
    const sx = (_v.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-_v.y * 0.5 + 0.5) * window.innerHeight;
    el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    return true;
  }

  /** display y clase del marcador solo si cambian. */
  function setDisplay(el, v) {
    if (el._display !== v) el.style.display = el._display = v;
  }
  function setClass(el, v) {
    if (el._class !== v) el.className = el._class = v;
  }

  function update() {
    if (!active) return;
    const players = getPlayers() || {};
    const selfId = getSelfId();
    const t = myTeam();

    // Reloj de la ronda (debajo del marcador)
    if (roundEndsLocal) {
      const txt = formatCountdown(roundEndsLocal - performance.now());
      if (clockEl.textContent !== txt) clockEl.textContent = txt;
    }

    // Resurgimiento y Carrera de armas: cuenta para reaparecer (en lugar de revivir) y aviso de borde del escenario
    if (respawns()) {
      const at = respawnLocal.get(selfId);
      const waiting = !localPlayer.alive && at;
      reviveBar.classList.toggle('hidden', !waiting);
      if (waiting) {
        const left = Math.max(0, at - performance.now());
        const txt = `Reapareces en ${Math.ceil(left / 1000)} s`;
        if (reviveText.textContent !== txt) reviveText.textContent = txt;
        reviveFill.style.width = `${(100 - (left / 5000) * 100).toFixed(0)}%`;
      }
      const near = localPlayer.alive && boundsWarningDistance(getMap(), localPlayer.x, localPlayer.z) < BOUNDS_WARN_M;
      boundsEl.classList.toggle('hidden', !near);
      // Muerto: arriba va el aviso de espectador (hud.js), que ocupa el mismo sitio que el arma de la Carrera
      const ggDead = !localPlayer.alive;
      if (ggEl._dead !== ggDead) ggEl.classList.toggle('tm-gg-dead', (ggEl._dead = ggDead));
    }

    // Quién sigue en pie en cada bando (puntos encendidos / apagados)
    const lists = { A: [], B: [] };
    for (const p of Object.values(players)) if (p && isTeamId(p.team) && !p.isDummy) lists[p.team].push(!p.alive ? 0 : p.downed ? 1 : 2);
    const key = `${lists.A.join('')}|${lists.B.join('')}`;
    if (key !== lastPipsKey) {
      lastPipsKey = key;
      for (const side of ['A', 'B']) {
        const alive = lists[side].filter((a) => a === 2).length; // en pie
        pipsEl[side].innerHTML =
          lists[side].sort((a, b) => b - a).map((a) => `<i class="${a === 2 ? 'on' : a === 1 ? 'down' : ''}"></i>`).join('') + `<b>${alive}</b>`;
      }
    }

    // Nombres sobre los aliados y marcas de revivir sobre los caídos
    const seen = new Set();
    const now = performance.now();
    // Abatido: cuánto queda para desangrarse (mientras lo reviven, el servidor detiene el reloj)
    const myDowned = localPlayer.alive ? localPlayer.downed : 0;
    downedEl.classList.toggle('hidden', !myDowned);
    document.body.classList.toggle('is-downed', Boolean(myDowned)); // sin panel de armas ni curas (style.css)
    if (myDowned && downedTime.textContent !== `${myDowned} s`) downedTime.textContent = `${myDowned} s`;

    const near = nearestRevivable();
    for (const p of Object.values(players)) {
      if (!p || p.id === selfId || !t || p.team !== t) continue;
      const entry = net.remotePlayers?.get(p.id);
      if (!p.alive) continue; // muerto: ya no se puede revivir
      const pos = entry ? entry.avatar.root.position : p;
      const d = Math.hypot(pos.x - localPlayer.x, pos.z - localPlayer.z);
      if (!p.downed && d > ALLY_TAG_MAX_DIST) continue;
      const el = marker(p.id);
      seen.add(p.id);
      if (!place(el, pos.x, pos.y + (p.downed ? 0.9 : 2.25), pos.z)) {
        setDisplay(el, 'none');
        continue;
      }
      // En cada fotograma solo cambia la posición (place): lo demás se escribe al cambiar (cada escritura del estilo o de
      // la clase invalidaba el estilo del marcador aunque fuera el mismo valor)
      setDisplay(el, '');
      if (el._color !== TEAMS[t].color) el.style.setProperty('--tm-c', (el._color = TEAMS[t].color));
      if (!p.downed) {
        setClass(el, 'tm-marker tm-marker-ally');
        // Nombre, vida y una flecha del color del bando: se distingue de un rival (placa roja) a cualquier distancia
        const html = `<span>${escapeHtml(p.name)}</span><i style="width:${Math.max(0, Math.min(100, (p.hp / (p.maxHp || 100)) * 100))}%"></i><u>▼</u>`;
        if (el._html !== html) el.innerHTML = el._html = html;
      } else {
        const rv = revives.get(p.id);
        const prog = rv ? Math.min(1, (now - rv.start) / rv.ms) : 0;
        setClass(el, `tm-marker tm-marker-down${near?.id === p.id ? ' tm-near' : ''}`);
        const label = rv ? 'Reviviendo…' : near?.id === p.id ? `Mantén ${keyHint('interact')} para revivir` : `${Math.round(d)} m · ${p.downed} s`;
        const html = `<b>✚</b><span>${escapeHtml(p.name)}</span><em>${label}</em><i style="width:${(prog * 100).toFixed(0)}%"></i>`;
        if (el._html !== html) el.innerHTML = el._html = html;
      }
    }
    // Captura la bandera: una marca sobre cada bandera y, con la del rival a cuestas, otra sobre la base propia
    if (isCtf() && info.flags) {
      const carrying = t && info.flags[t === 'A' ? 'B' : 'A']?.carrier === selfId;
      for (const team of ['A', 'B']) {
        const flag = info.flags[team];
        const pos = getFlagPosition(team);
        if (!flag || !pos || flag.carrier === selfId) continue;
        const id = `flag-${team}`;
        const el = marker(id);
        seen.add(id);
        if (!place(el, pos.x, pos.y + 3.1, pos.z)) {
          setDisplay(el, 'none');
          continue;
        }
        setDisplay(el, '');
        if (el._color !== TEAMS[team].color) el.style.setProperty('--tm-c', (el._color = TEAMS[team].color));
        setClass(el, `tm-marker tm-marker-flag${flag.state === 'base' ? '' : ' tm-flag-out'}`);
        const d = Math.round(Math.hypot(pos.x - localPlayer.x, pos.z - localPlayer.z));
        const html = `<b>⚑</b><span>${escapeHtml(ctfFlagLabel(flag, team, t, players))}</span><em>${d} m</em>`;
        if (el._html !== html) el.innerHTML = el._html = html;
      }
      const home = carrying ? info.flags[t]?.base : null;
      if (home) {
        const el = marker('flag-home');
        seen.add('flag-home');
        if (place(el, home.x, home.y + 1.6, home.z)) {
          setDisplay(el, '');
          if (el._color !== TEAMS[t].color) el.style.setProperty('--tm-c', (el._color = TEAMS[t].color));
          setClass(el, 'tm-marker tm-marker-flag tm-flag-home');
          const d = Math.round(Math.hypot(home.x - localPlayer.x, home.z - localPlayer.z));
          const html = `<b>▼</b><span>${info.flags[t].state === 'base' ? 'Entrega aquí' : 'Recupera tu bandera para entregar'}</span><em>${d} m</em>`;
          if (el._html !== html) el.innerHTML = el._html = html;
        } else setDisplay(el, 'none');
      }
    }
    for (const [id, el] of markers) {
      if (!seen.has(id)) {
        el.remove();
        markers.delete(id);
      }
    }

    // Barra central: reviviendo a alguien o siendo revivido (Resurgimiento la usa para la cuenta de reaparición)
    if (respawns()) return;
    let bar = null;
    for (const [targetId, rv] of revives) {
      if (rv.reviverId === selfId) bar = { text: `Reviviendo a ${players[targetId]?.name || 'tu compañero'}`, rv };
      else if (targetId === selfId) bar = { text: `${players[rv.reviverId]?.name || 'Un compañero'} te está reviviendo`, rv };
    }
    reviveBar.classList.toggle('hidden', !bar);
    if (bar) {
      reviveText.textContent = bar.text;
      reviveFill.style.width = `${Math.min(100, ((now - bar.rv.start) / bar.rv.ms) * 100).toFixed(0)}%`;
    }
  }

  return {
    start,
    hide,
    roundOver,
    resurgenceState,
    ctfFlag,
    gunGameState,
    respawned,
    reviveState,
    revived,
    update,
    nearestRevivable,
    isActive: () => active,
    showBanner
  };
}
