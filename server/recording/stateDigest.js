// server/recording/stateDigest.js
// Resumen del estado de la sala en un tick (migración a Rust): el grabador lo guarda y el reproductor lo compara. Si dos
// ejecuciones dan el mismo resumen en cada tick, jugaron la misma partida. stateRows da ese mismo estado a la vista, para
// buscar la diferencia (npm run repetir -- <archivo> --traza <tick>).
// Si cambia lo que mira, las grabaciones hechas antes no se pueden comparar: sube RECORDING_VERSION (matchRecorder.js).

import { createHash } from 'node:crypto';

const _float = new Float64Array(1);
const _halves = new Uint32Array(_float.buffer); // (little-endian, como todos los equipos donde corre Node)

/** Los 64 bits de un número en hexadecimal: Rust no tiene que imitar cómo escribe los números JavaScript. */
function bits(n) {
  if (typeof n !== 'number') return null;
  _float[0] = n;
  return _halves[1].toString(16).padStart(8, '0') + _halves[0].toString(16).padStart(8, '0');
}

const byId = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

/** Filas de un mapa id → número, ordenadas por id. @param {Iterable<[string, number]>} entries */
const numbersById = (entries) => [...entries].map(([id, n]) => [id, bits(n)]).sort(byId);

function playerRow(p) {
  return [
    p.id, bits(p.x), bits(p.y), bits(p.z), bits(p.yaw), bits(p.hp), bits(p.armor), bits(p.shield), Boolean(p.alive),
    Boolean(p.downed), p.state ?? null, p.equipped ?? null, bits(p.reserveAmmo), bits(p.medkits), bits(p.bandages),
    bits(p.kills), bits(p.reloadingUntil)
  ];
}

/** Lo que lleva: [arma, disponible, cargador, reserva propia] de las que tienen algo, y los explosivos con su cantidad. */
function weaponsRow(p) {
  const guns = [];
  for (const id in p.weapons) {
    const w = p.weapons[id];
    if (w.unlocked || w.mag || w.reserve) guns.push([id, Boolean(w.unlocked), bits(w.mag), bits(w.reserve)]);
  }
  return [p.id, guns, numbersById(Object.entries(p.throwables ?? {}))];
}

function bulletRows(pool) {
  const rows = [];
  for (let i = 0; i < (pool?.count ?? 0); i++) {
    rows.push([
      bits(pool.ox[i]), bits(pool.oy[i]), bits(pool.oz[i]), bits(pool.vx[i]), bits(pool.vy[i]), bits(pool.vz[i]),
      bits(pool.t[i]), bits(pool.travelled[i]), bits(pool.dmgScale[i])
    ]);
  }
  return rows;
}

/** Puertas y ventanas: solo las que ya no están como al empezar el mapa (cerradas y enteras). */
function changedRows(items, row) {
  const rows = [];
  for (const [id, item] of items ?? []) {
    const flags = row(item);
    if (flags.some(Boolean)) rows.push([id, ...flags]);
  }
  return rows;
}

function matchRow(room) {
  const tm = room.teamMatch;
  const storm = room.storm;
  return {
    phase: room.phase,
    alive: bits(room.getAliveCount?.() ?? 0),
    storm: storm ? [bits(storm.centerX), bits(storm.centerZ), bits(storm.radius)] : null,
    team: tm && {
      kind: tm.kind ?? null,
      round: bits(tm.round),
      roundState: tm.roundState ?? null,
      score: numbersById(Object.entries(tm.score ?? {})),
      deaths: tm.deaths instanceof Map ? numbersById(tm.deaths) : numbersById(Object.entries(tm.deaths ?? {})),
      levels: numbersById(tm.levels ?? []),
      respawnAt: numbersById(tm.respawnAt ?? [])
    }
  };
}

/**
 * Estado de la sala por temas. Jugadores van por id; lo demás, en el orden en que se creó (el de sus ids o del mapa).
 * @param {any} room sala (GameRoom)
 * @returns {Record<string, any>}
 */
export function stateRows(room) {
  const players = [...room.players.values()];
  return {
    match: matchRow(room),
    random: bits(room.randomCalls), // una petición de más se ve aquí en su tick, y no cuando ya cambió el juego
    players: players.map(playerRow).sort(byId),
    weapons: players.map(weaponsRow).sort(byId),
    loot: [...(room.loot?.values() ?? [])].map((l) => [l.id, l.type, l.variant ?? null, bits(l.count), Boolean(l.opened)]),
    doors: changedRows(room.doorsById, (d) => [Boolean(d.isOpen), Boolean(d.destroyed)]),
    windows: changedRows(room.windowsById, (w) => [Boolean(w.broken)]),
    containers: (room.map?.containers ?? []).map((c) => [bits(c.id), bits(c.y), Boolean(c.destroyed)]),
    bullets: bulletRows(room.bulletPool),
    projectiles: [...(room.projectiles?.values() ?? [])].map((g) => [
      bits(g.id), g.type, g.owner ?? null, bits(g.x), bits(g.y), bits(g.z), bits(g.vx), bits(g.vy), bits(g.vz), Boolean(g.resting)
    ]),
    areas: (room.areaEffects ?? []).map((a) => [bits(a.id), a.kind, bits(a.x), bits(a.y), bits(a.z), bits(a.r), bits(a.until)])
  };
}

/** Un valor cualquiera con sus números en bits; los Map van como parejas y los Set como listas. */
function deepBits(v) {
  if (typeof v === 'number') return bits(v);
  if (v instanceof Map) return [...v].map(deepBits);
  if (v instanceof Set) return [...v].map(deepBits);
  if (Array.isArray(v)) return v.map(deepBits);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepBits(x)]));
}

/** El agente de un bot en la multitud de Detour (server/nav/botCrowd.js), o null si no tiene. */
function crowdRow(crowd, id) {
  const entry = crowd?.entries.get(id);
  if (!entry) return null;
  const { agent, ...rest } = entry;
  return deepBits({ ...rest, state: agent.state(), targetState: agent.raw.targetState, pos: agent.position(), vel: agent.velocity() });
}

/**
 * Las filas de stateRows y lo que recuerda cada bot, que no entra en el resumen: si un bot decide mal, aquí se ve en su
 * tick, y no cuando ya caminó a otro lado.
 * @param {any} room sala (GameRoom)
 * @returns {Record<string, any>}
 */
export function traceRows(room) {
  const bots = [...room.players.values()].filter((p) => p.isBot && p.ai);
  return {
    ...stateRows(room),
    bots: bots.map((p) => {
      const ai = deepBits(p.ai);
      delete ai.navPathBuf; // es el mismo arreglo que navPath
      return { id: p.id, ai, crowd: crowdRow(room._botCrowd, p.id) };
    })
  };
}

/** @param {Record<string, any>} rows filas de stateRows @returns {string} 16 cifras hexadecimales */
export function rowsDigest(rows) {
  return createHash('sha1').update(JSON.stringify(rows)).digest('hex').slice(0, 16);
}

/** @param {any} room sala (GameRoom) @returns {string} 16 cifras hexadecimales */
export function stateDigest(room) {
  return rowsDigest(stateRows(room));
}
