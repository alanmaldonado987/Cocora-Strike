// client/js/ui/teamLobby.js
// Panel del modo Equipos (y, con mode 'resurgence', del modo Resurgimiento: las mismas columnas de bandos con otras
// opciones; shared/resurgenceMode.js) en la sala: tamaño (2 vs 2, 4 vs 4 o personalizada), los dos bandos con sus jugadores
// (cada uno elige el suyo; el anfitrión puede mover a los demás) y las opciones de la partida, que solo cambia el
// anfitrión. Los bandos pueden quedar disparejos; los huecos se rellenan con bots si la opción está activa.

import { iconSvg } from './icons.js';
import {
  TEAMS,
  TEAM_PRESETS,
  TEAM_SIZE_MAX,
  ROUNDS_TO_WIN_OPTIONS,
  ROUND_TIME_OPTIONS,
  REVIVE_SEC_OPTIONS,
  REVIVE_HP_OPTIONS,
  START_HP_OPTIONS,
  ZONE_SIZES,
  STORM_DELAY_OPTIONS,
  STORM_CLOSE_OPTIONS,
  STORM_FINAL_RADIUS_OPTIONS,
  TEAM_WEAPON_MODES,
  DEFAULT_TEAM_CONFIG,
  teamWeaponLabel
} from '/shared/teamMode.js';
import { escapeHtml } from './elements.js';
import { resurgenceMapCards } from './resurgenceText.js';
import {
  RESURGENCE_TEAM_SIZES,
  RESURGENCE_DURATIONS,
  RESURGENCE_WEAPON_MODES,
  RESURGENCE_MAP_IDS,
  DEFAULT_RESURGENCE_CONFIG
} from '/shared/resurgenceMode.js';
import { CTF_TEAM_SIZES, CTF_DURATIONS, CTF_CAPTURES_TO_WIN, CTF_RETURN_OPTIONS, CTF_WEAPON_MODES, CTF_MAP_IDS, DEFAULT_CTF_CONFIG } from '/shared/ctfMode.js';
import { GUN_GAME_PLAYER_COUNTS, GUN_GAME_DURATIONS, GUN_GAME_MAP_IDS, DEFAULT_GUN_GAME_CONFIG } from '/shared/gunGameMode.js';

const DIFFICULTY_LABEL = { easy: 'Fácil', normal: 'Normal', hard: 'Difícil' };

const fmtTime = (s) => (s === 0 ? 'Sin límite' : s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`);

/** Apartados en que se muestran las opciones. */
const GROUPS = { match: 'Partida', players: 'Jugadores', zone: 'Zona', bots: 'Bots y fauna' };

/** Opciones (clave, apartado, etiqueta, valores y su texto). Los booleanos van como Sí/No. */
const FIELDS = [
  { key: 'planeDrop', group: 'match', label: 'Saltar del avión', bool: true },
  { key: 'roundsToWin', group: 'match', label: 'Rondas para ganar', values: ROUNDS_TO_WIN_OPTIONS, text: (v) => `Primero a ${v}` },
  { key: 'roundTimeSec', group: 'match', label: 'Tiempo por ronda', values: ROUND_TIME_OPTIONS, text: fmtTime },
  { key: 'weapons', group: 'match', label: 'Armas', values: TEAM_WEAPON_MODES, text: teamWeaponLabel },
  { key: 'loot', group: 'match', label: 'Botín en el mapa', bool: true },
  { key: 'friendlyFire', group: 'players', label: 'Fuego aliado', bool: true },
  { key: 'revive', group: 'players', label: 'Revivir aliados', bool: true },
  { key: 'reviveSec', group: 'players', label: 'Tiempo para revivir', values: REVIVE_SEC_OPTIONS, text: (v) => `${v} s`, dependsOn: 'revive' },
  { key: 'reviveHp', group: 'players', label: 'Vida al revivir', values: REVIVE_HP_OPTIONS, text: (v) => `${v} HP`, dependsOn: 'revive' },
  { key: 'startHp', group: 'players', label: 'Vida inicial', values: START_HP_OPTIONS, text: (v) => `${v} HP` },
  { key: 'zone', group: 'zone', label: 'Zona de combate', values: Object.keys(ZONE_SIZES), text: (v) => (ZONE_SIZES[v].fullMap ? `${ZONE_SIZES[v].label} (todo el valle)` : `${ZONE_SIZES[v].label} (${ZONE_SIZES[v].radius * 2} m)`) },
  { key: 'stormCloseSec', group: 'zone', label: 'Cierre de la zona', values: STORM_CLOSE_OPTIONS, text: (v) => (v === 0 ? 'No se cierra' : `En ${fmtTime(v)}`) },
  { key: 'stormDelaySec', group: 'zone', label: 'Empieza a cerrarse', values: STORM_DELAY_OPTIONS, text: (v) => (v === 0 ? 'Al aterrizar' : `${fmtTime(v)} después`), dependsOn: 'stormCloseSec' },
  { key: 'stormFinalRadius', group: 'zone', label: 'Zona final', values: STORM_FINAL_RADIUS_OPTIONS, text: (v) => `${v * 2} m de ancho`, dependsOn: 'stormCloseSec' },
  { key: 'fillBots', group: 'bots', label: 'Rellenar con bots', bool: true },
  { key: 'botDifficulty', group: 'bots', label: 'Dificultad de los bots', values: Object.keys(DIFFICULTY_LABEL), text: (v) => DIFFICULTY_LABEL[v], dependsOn: 'fillBots' },
  { key: 'wildlife', group: 'bots', label: 'Fauna (osos, jaguares)', bool: true }
];

/** Opciones del modo Resurgimiento. */
const RESURGENCE_FIELDS = [
  { key: 'teamSize', group: 'match', label: 'Tamaño de cada escuadra', values: RESURGENCE_TEAM_SIZES, text: (v) => `${v} por escuadra` },
  { key: 'durationSec', group: 'match', label: 'Duración', values: RESURGENCE_DURATIONS, text: fmtTime },
  { key: 'weapons', group: 'match', label: 'Arma inicial', values: RESURGENCE_WEAPON_MODES, text: teamWeaponLabel },
  { key: 'fillBots', group: 'bots', label: 'Rellenar con bots', bool: true },
  { key: 'botDifficulty', group: 'bots', label: 'Dificultad de los bots', values: Object.keys(DIFFICULTY_LABEL), text: (v) => DIFFICULTY_LABEL[v], dependsOn: 'fillBots' }
];

/** Opciones del modo Captura la bandera. */
const CTF_FIELDS = [
  { key: 'teamSize', group: 'match', label: 'Tamaño de cada escuadra', values: CTF_TEAM_SIZES, text: (v) => `${v} por escuadra` },
  { key: 'capturesToWin', group: 'match', label: 'Capturas para ganar', values: CTF_CAPTURES_TO_WIN, text: (v) => (v === 1 ? 'La primera captura' : `Primero a ${v}`) },
  { key: 'durationSec', group: 'match', label: 'Duración', values: CTF_DURATIONS, text: fmtTime },
  { key: 'returnSec', group: 'match', label: 'Bandera caída vuelve a su base', values: CTF_RETURN_OPTIONS, text: (v) => `A los ${v} s` },
  { key: 'weapons', group: 'match', label: 'Arma inicial', values: CTF_WEAPON_MODES, text: teamWeaponLabel },
  { key: 'fillBots', group: 'bots', label: 'Rellenar con bots', bool: true },
  { key: 'botDifficulty', group: 'bots', label: 'Dificultad de los bots', values: Object.keys(DIFFICULTY_LABEL), text: (v) => DIFFICULTY_LABEL[v], dependsOn: 'fillBots' }
];

/** Opciones del modo Carrera de armas (todos contra todos: sin bandos). */
const GUN_GAME_FIELDS = [
  { key: 'players', group: 'match', label: 'Jugadores', values: GUN_GAME_PLAYER_COUNTS, text: (v) => `${v} en la partida` },
  { key: 'durationSec', group: 'match', label: 'Tiempo límite', values: GUN_GAME_DURATIONS, text: fmtTime },
  { key: 'fillBots', group: 'bots', label: 'Rellenar con bots', bool: true },
  { key: 'botDifficulty', group: 'bots', label: 'Dificultad de los bots', values: Object.keys(DIFFICULTY_LABEL), text: (v) => DIFFICULTY_LABEL[v], dependsOn: 'fillBots' }
];

/**
 * @param {{ root: HTMLElement, net: object, audio: object, getSelfId: () => string|null, mode?: 'teams'|'resurgence'|'gungame'|'ctf' }} deps
 */
export function createTeamLobby({ root, net, audio, getSelfId, mode = 'teams' }) {
  const ctf = mode === 'ctf';
  // Captura la bandera usa las columnas de escuadras del Resurgimiento, con sus propias opciones
  const resurgence = mode === 'resurgence' || ctf;
  // Carrera de armas: escenario, opciones y bots, sin columnas de bandos
  const gunGame = mode === 'gungame';
  const scenario = resurgence || gunGame;
  const fieldList = gunGame ? GUN_GAME_FIELDS : ctf ? CTF_FIELDS : resurgence ? RESURGENCE_FIELDS : FIELDS;
  const groups = scenario ? { match: 'Partida', bots: 'Bots' } : GROUPS;
  const defaults = gunGame ? DEFAULT_GUN_GAME_CONFIG : ctf ? DEFAULT_CTF_CONFIG : resurgence ? DEFAULT_RESURGENCE_CONFIG : DEFAULT_TEAM_CONFIG;
  const noun = resurgence ? 'Escuadra' : 'Equipo';
  let state = null; // último LOBBY_STATE
  let config = { ...defaults };
  const isHost = () => Boolean(state?.hostId) && state.hostId === getSelfId();

  root.innerHTML = `
    <section class="tm-maps-wrap hidden"><h3>Mapa</h3><div class="tm-maps" role="radiogroup" aria-label="Mapa"></div></section>
    <div class="tm-presets" role="group" aria-label="Tamaño de los equipos"></div>
    <div class="tm-columns">
      <section class="tm-col" data-team="A"></section>
      <section class="tm-col tm-col-none" data-team=""></section>
      <section class="tm-col" data-team="B"></section>
    </div>
    <div class="tm-config"></div>
    <p class="tm-note lb-drawer-note"></p>`;
  const presetsEl = root.querySelector('.tm-presets');
  const mapsWrap = root.querySelector('.tm-maps-wrap');
  const mapsEl = root.querySelector('.tm-maps');
  const configEl = root.querySelector('.tm-config');
  const noteEl = root.querySelector('.tm-note');
  const cols = {
    A: root.querySelector('[data-team="A"]'),
    none: root.querySelector('[data-team=""]'),
    B: root.querySelector('[data-team="B"]')
  };

  function sendConfig(patch) {
    audio?.init?.();
    config = { ...config, ...patch };
    if (gunGame) net.setGunGameConfig(config);
    else if (ctf) net.setCtfConfig(config);
    else if (resurgence) net.setResurgenceConfig(config);
    else net.setTeamConfig(config);
  }

  // ---- Clics: elegir bando, mover jugadores (anfitrión), tamaño ----
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn || btn.disabled) return;
    audio?.init?.();
    audio?.playSelect?.();
    const team = btn.dataset.team || null;
    if (btn.dataset.act === 'join') net.setTeam(team);
    else if (btn.dataset.act === 'move' && isHost()) net.moveToTeam(btn.dataset.id, team);
    else if (btn.dataset.act === 'map' && isHost()) sendConfig({ mapId: btn.dataset.map });
    else if (btn.dataset.act === 'preset' && isHost()) {
      const preset = btn.dataset.preset;
      const size = TEAM_PRESETS[preset].teamSize ?? config.teamSize;
      sendConfig({ preset, teamSize: size });
    }
  });
  configEl.addEventListener('change', (e) => {
    const el = e.target.closest('[data-key]');
    if (!el || !isHost()) return;
    const key = el.dataset.key;
    let value = el.value;
    if (el.dataset.bool) value = value === 'true';
    else if (/^-?\d+$/.test(value)) value = Number(value);
    sendConfig({ [key]: value });
  });

  function playerRow(p, selfId, host) {
    const self = p.id === selfId;
    const moves = host && !self
      ? ['A', 'B']
          .filter((t) => t !== p.team)
          .map((t) => `<button type="button" class="chip-btn tm-move" data-act="move" data-team="${t}" data-id="${escapeHtml(p.id)}" title="Pasar a ${escapeHtml(p.name)} a la ${noun.toLowerCase()} ${TEAMS[t].label}" style="--tm-c:${TEAMS[t].color}">→ ${TEAMS[t].label}</button>`)
          .join('')
      : '';
    return `<li class="player-chip tm-player${self ? ' tm-self' : ''}">
      <span>${escapeHtml(p.name)}</span>
      <span class="chip-tag">${self ? 'TÚ' : ''}${p.id === state.hostId ? ` ${iconSvg('crown')}` : ''}</span>
      ${moves ? `<span class="chip-actions">${moves}</span>` : ''}
    </li>`;
  }

  function renderColumn(key, players, selfId, host, myTeam) {
    const el = cols[key];
    const team = key === 'none' ? null : key;
    const size = config.teamSize;
    const bots = team && config.fillBots ? Math.max(0, size - players.length) : 0;
    const joinBtn =
      myTeam === team
        ? ''
        : `<button type="button" class="tm-join" data-act="join" data-team="${team || ''}">${team ? 'Unirme' : 'Sin bando'}</button>`;
    const title = team
      ? `<span class="tm-dot" style="background:${TEAMS[team].color}"></span>${noun} ${TEAMS[team].label}`
      : 'Sin bando';
    const count = team ? `<span class="tm-count">${players.length}/${size}</span>` : '';
    el.style.setProperty('--tm-c', team ? TEAMS[team].color : '#64748b');
    el.innerHTML = `
      <header class="tm-col-head"><strong>${title}</strong>${count}</header>
      <ul class="tm-list">${players.map((p) => playerRow(p, selfId, host)).join('') || `<li class="tm-empty">${team ? 'Nadie todavía' : 'Se reparten al empezar'}</li>`}</ul>
      ${bots ? `<p class="tm-bots">+ ${bots} bot${bots === 1 ? '' : 's'} al empezar</p>` : ''}
      ${team && players.length > size ? '<p class="tm-bots tm-warn">Más jugadores que el tamaño elegido: los bandos quedan disparejos</p>' : ''}
      ${joinBtn}`;
  }

  /** Selector de mapa (Resurgimiento): una tarjeta por escenario; el anfitrión elige, los demás ven cuál va. */
  function renderMaps(host) {
    mapsWrap.classList.toggle('hidden', !scenario);
    if (!scenario) return;
    mapsEl.innerHTML = resurgenceMapCards(gunGame ? GUN_GAME_MAP_IDS : ctf ? CTF_MAP_IDS : RESURGENCE_MAP_IDS, config.mapId, host)
      .map((c) => `<button type="button" class="tm-map${c.selected ? ' selected' : ''}" data-act="map" data-map="${escapeHtml(c.id)}" role="radio" aria-checked="${c.selected}"${c.disabled ? ' disabled' : ''}>
        ${c.thumb ? `<img src="${escapeHtml(c.thumb)}" alt="" loading="lazy">` : '<span class="tm-map-noimg"></span>'}
        <span class="tm-map-name">${escapeHtml(c.label)}</span>
        ${c.blurb ? `<span class="tm-map-blurb">${escapeHtml(c.blurb)}</span>` : ''}
      </button>`)
      .join('');
  }

  function renderConfig(host) {
    const fields = fieldList.map((f) => {
      const disabled = !host || (f.dependsOn && !config[f.dependsOn]);
      const options = f.bool
        ? [true, false].map((v) => `<option value="${v}"${config[f.key] === v ? ' selected' : ''}>${v ? 'Sí' : 'No'}</option>`).join('')
        : f.values.map((v) => `<option value="${v}"${config[f.key] === v ? ' selected' : ''}>${escapeHtml(f.text(v))}</option>`).join('');
      const html = `<div class="config-field"><label>${f.label}</label>
        <select data-key="${f.key}" aria-label="${f.label}"${f.bool ? ' data-bool="1"' : ''}${disabled ? ' disabled' : ''}>${options}</select></div>`;
      return { group: f.group, html };
    });
    if (!scenario && config.preset === 'custom') {
      const sizes = Array.from({ length: TEAM_SIZE_MAX }, (_, i) => i + 1)
        .map((n) => `<option value="${n}"${config.teamSize === n ? ' selected' : ''}>${n} por equipo</option>`)
        .join('');
      fields.unshift({ group: 'match', html: `<div class="config-field"><label>Tamaño de cada equipo</label>
        <select data-key="teamSize" aria-label="Tamaño de cada equipo"${host ? '' : ' disabled'}>${sizes}</select></div>` });
    }
    configEl.innerHTML = Object.entries(groups)
      .map(([id, title]) => `<section class="tm-group"><h3>${title}</h3>${fields.filter((f) => f.group === id).map((f) => f.html).join('')}</section>`)
      .join('');
  }

  /** Redibuja con el estado de la sala (lista de jugadores, bandos, anfitrión y opciones). */
  function render(data) {
    state = data;
    const incoming = gunGame ? data.gunGameConfig : ctf ? data.ctfConfig : resurgence ? data.resurgenceConfig : data.teamConfig;
    if (incoming) config = { ...defaults, ...incoming };
    const selfId = getSelfId();
    const host = isHost();
    const humans = (data.players || []).filter((p) => !p.isBot);
    const myTeam = humans.find((p) => p.id === selfId)?.team || null;
    presetsEl.classList.toggle('hidden', scenario);
    root.querySelector('.tm-columns').classList.toggle('hidden', gunGame);
    presetsEl.innerHTML = scenario ? '' : Object.entries(TEAM_PRESETS)
      .map(([id, p]) => `<button type="button" class="tm-preset${config.preset === id ? ' selected' : ''}" data-act="preset" data-preset="${id}"${host ? '' : ' disabled'}>${p.label}</button>`)
      .join('');
    renderColumn('A', humans.filter((p) => p.team === 'A'), selfId, host, myTeam);
    renderColumn('none', humans.filter((p) => p.team !== 'A' && p.team !== 'B'), selfId, host, myTeam);
    renderColumn('B', humans.filter((p) => p.team === 'B'), selfId, host, myTeam);
    renderConfig(host);
    renderMaps(host);
    noteEl.textContent = gunGame
      ? host
        ? 'Tú configuras la partida. Todos contra todos: cada baja te da el arma siguiente de una lista al azar (todas menos el Javelin) y la última es el machete. Gana la primera baja con el machete o, si se acaba el tiempo, quien vaya más adelante. Al morir reapareces a los 5 s.'
        : 'Solo el anfitrión cambia las opciones e inicia la partida. Todos contra todos: cada baja te da el arma siguiente y gana la primera baja con el machete.'
      : host
      ? ctf
        ? 'Tú configuras la partida. Roba la bandera de la otra escuadra y llévala a tu base: solo cuenta si la tuya está en casa. Si caes con ella, queda en el suelo; toca la tuya para devolverla. Al morir reapareces a los 5 s.'
        : resurgence
        ? 'Tú configuras la partida. Al morir reapareces a los 5 s con el arma inicial; al acabar el tiempo gana la escuadra con más bajas (si empatan, la de menos muertes).'
        : 'Tú configuras la partida. Gana la ronda el equipo que elimine al otro; si se acaba el tiempo, el que tenga más gente en pie. Mantén E junto al cuerpo de un aliado para revivirlo.'
      : `Solo el anfitrión cambia las opciones e inicia la partida. Elige tu ${resurgence ? 'escuadra' : 'bando'} con «Unirme».`;
  }

  return { render };
}
