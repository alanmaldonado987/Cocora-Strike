// shared/teamMode.js
// Modo Equipos (equipo contra equipo por rondas): configuración que elige el anfitrión, su validación y ayudas que
// comparten servidor y cliente. Cada ronda empieza saltando del avión sobre la zona de combate, como en Battle
// Royale (planeDrop, por defecto), o en tierra, en la base de cada equipo; gana la ronda el equipo
// que elimina al otro (o el que tenga más gente en pie cuando se acaba el tiempo) y la partida, el primero en
// ganar `roundsToWin` rondas. A los aliados caídos se les puede revivir junto a su cuerpo.
// @ts-check

import { WEAPONS, BOT_DIFFICULTIES } from './config.js';

/** Los dos bandos. */
export const TEAM_IDS = Object.freeze(/** @type {const} */ (['A', 'B']));

/** Nombre y color de cada bando (el color marca nombres, marcadores y el marcador de rondas). */
export const TEAMS = Object.freeze({
  A: Object.freeze({ id: 'A', label: 'Amarillo', color: '#facc15' }),
  B: Object.freeze({ id: 'B', label: 'Azul', color: '#38bdf8' })
});

/** Tamaños de equipo predefinidos; «personalizada» deja elegir el tamaño (y bandos disparejos). */
export const TEAM_PRESETS = Object.freeze({
  '2v2': Object.freeze({ label: '2 vs 2', teamSize: 2 }),
  '4v4': Object.freeze({ label: '4 vs 4', teamSize: 4 }),
  custom: Object.freeze({ label: 'Personalizada', teamSize: null })
});

export const TEAM_SIZE_MAX = 8;
export const ROUNDS_TO_WIN_OPTIONS = Object.freeze([1, 2, 3, 4, 5, 7]);
/** Duración de cada ronda en segundos (0 = sin límite). */
export const ROUND_TIME_OPTIONS = Object.freeze([60, 120, 180, 300, 600, 0]);
export const REVIVE_SEC_OPTIONS = Object.freeze([2, 3, 4, 6, 8]);
export const REVIVE_HP_OPTIONS = Object.freeze([25, 40, 60, 100]);
export const START_HP_OPTIONS = Object.freeze([100, 150, 200]);

/** Tamaño de la zona de combate: distancia entre las dos bases y radio de la zona segura (m). */
export const ZONE_SIZES = Object.freeze({
  small: Object.freeze({ label: 'Pequeña', baseDistance: 45, radius: 48 }),
  medium: Object.freeze({ label: 'Mediana', baseDistance: 80, radius: 75 }),
  large: Object.freeze({ label: 'Grande', baseDistance: 130, radius: 115 })
});

/** Momento de la ronda: combatiendo o en la pausa con el marcador entre rondas. */
export const TEAM_ROUND_STATE = Object.freeze({ FIGHTING: 'fighting', INTERMISSION: 'intermission' });

/** Daño por segundo fuera de la zona de combate. */
export const TEAM_ZONE_DPS = 8;

/** Armas con las que se puede limitar la partida («solo esta arma»). */
export const TEAM_WEAPON_IDS = Object.freeze(
  ['pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'rocket_launcher'].filter(
    (id) => Boolean(WEAPONS[id])
  )
);

/**
 * Opciones de armamento: 'loot' (se empieza con machete y se busca en el mapa), 'all' (todo el arsenal desde el
 * principio), 'fists' (solo machete) o el id de un arma (todos con esa arma y nada más).
 */
export const TEAM_WEAPON_MODES = Object.freeze(['loot', 'all', 'fists', ...TEAM_WEAPON_IDS]);

/** Nombre legible de una opción de armamento. */
export function teamWeaponLabel(mode) {
  if (mode === 'loot') return 'Las del mapa (botín)';
  if (mode === 'all') return 'Arsenal completo';
  if (mode === 'fists') return 'Solo machete';
  return `Solo ${WEAPONS[mode]?.label || mode}`;
}

export const DEFAULT_TEAM_CONFIG = Object.freeze({
  preset: '4v4',
  teamSize: 4,
  planeDrop: true,
  roundsToWin: 3,
  roundTimeSec: 180,
  friendlyFire: false,
  revive: true,
  reviveSec: 4,
  reviveHp: 40,
  weapons: 'loot',
  loot: true,
  startHp: 100,
  fillBots: true,
  botDifficulty: 'normal',
  zone: 'medium',
  wildlife: false
});

const pick = (v, list, d) => (list.includes(v) ? v : d);

/**
 * Configuración del modo Equipos válida a partir de lo que mande el cliente (lo desconocido toma el valor anterior
 * o el de fábrica).
 * @param {unknown} raw
 * @param {typeof DEFAULT_TEAM_CONFIG} [base]
 */
export function sanitizeTeamConfig(raw, base = DEFAULT_TEAM_CONFIG) {
  const r = /** @type {Record<string, any>} */ (raw && typeof raw === 'object' ? raw : {});
  const preset = Object.hasOwn(TEAM_PRESETS, r.preset) ? r.preset : base.preset;
  const fixed = TEAM_PRESETS[/** @type {keyof typeof TEAM_PRESETS} */ (preset)].teamSize;
  const sizeIn = Number.isInteger(r.teamSize) ? r.teamSize : base.teamSize;
  const bool = (k) => (typeof r[k] === 'boolean' ? r[k] : base[k]);
  return {
    preset,
    teamSize: fixed ?? Math.max(1, Math.min(TEAM_SIZE_MAX, sizeIn)),
    planeDrop: bool('planeDrop'),
    roundsToWin: pick(r.roundsToWin, ROUNDS_TO_WIN_OPTIONS, base.roundsToWin),
    roundTimeSec: pick(r.roundTimeSec, ROUND_TIME_OPTIONS, base.roundTimeSec),
    friendlyFire: bool('friendlyFire'),
    revive: bool('revive'),
    reviveSec: pick(r.reviveSec, REVIVE_SEC_OPTIONS, base.reviveSec),
    reviveHp: pick(r.reviveHp, REVIVE_HP_OPTIONS, base.reviveHp),
    weapons: pick(r.weapons, TEAM_WEAPON_MODES, base.weapons),
    loot: bool('loot'),
    startHp: pick(r.startHp, START_HP_OPTIONS, base.startHp),
    fillBots: bool('fillBots'),
    botDifficulty: typeof r.botDifficulty === 'string' && Object.hasOwn(BOT_DIFFICULTIES, r.botDifficulty)
      ? r.botDifficulty
      : base.botDifficulty,
    zone: Object.hasOwn(ZONE_SIZES, r.zone) ? r.zone : base.zone,
    wildlife: bool('wildlife')
  };
}

/** ¿Es un id de bando válido? */
export function isTeamId(t) {
  return t === 'A' || t === 'B';
}

/** El bando contrario. */
export function otherTeam(t) {
  return t === 'A' ? 'B' : 'A';
}

/**
 * ¿Son aliados? (mismo bando y personas distintas). Fuera del modo Equipos nadie tiene bando y nadie es aliado.
 * @param {{ id?: string, team?: string|null }|null|undefined} a
 * @param {{ id?: string, team?: string|null }|null|undefined} b
 */
export function isAlly(a, b) {
  return Boolean(a && b && a.team && a.team === b.team && a.id !== b.id);
}

/**
 * Ganador de una ronda que se acabó por tiempo: el bando con más gente en pie; si empatan, el de más vida sumada;
 * si también empatan, nadie (empate).
 * @param {{ team?: string|null, alive: boolean, hp: number }[]} players
 * @returns {'A'|'B'|null}
 */
export function timeoutRoundWinner(players) {
  const count = { A: 0, B: 0 };
  const hp = { A: 0, B: 0 };
  for (const p of players) {
    if (!p.alive || !isTeamId(p.team)) continue;
    const t = /** @type {'A'|'B'} */ (p.team);
    count[t] += 1;
    hp[t] += Math.max(0, p.hp);
  }
  if (count.A !== count.B) return count.A > count.B ? 'A' : 'B';
  if (hp.A !== hp.B) return hp.A > hp.B ? 'A' : 'B';
  return null;
}

/**
 * Reparte a quien no tenga bando en el que tenga menos gente (A si empatan). No toca a quien ya eligió.
 * @param {{ team?: string|null }[]} players
 */
export function assignMissingTeams(players) {
  const count = { A: 0, B: 0 };
  for (const p of players) if (isTeamId(p.team)) count[/** @type {'A'|'B'} */ (p.team)] += 1;
  for (const p of players) {
    if (isTeamId(p.team)) continue;
    p.team = count.A <= count.B ? 'A' : 'B';
    count[/** @type {'A'|'B'} */ (p.team)] += 1;
  }
  return count;
}
