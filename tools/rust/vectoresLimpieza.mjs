// tools/rust/vectoresLimpieza.mjs
// Vectores de lo que el servidor deja pasar (rust/cocora-server/src/limpieza.rs): Node escribe en
// rust/cocora-server/tests/data/ qué hace `server/validation.js` con cada mensaje y `cargo test -p cocora-server` lo compara.
//
//   node tools/rust/vectoresLimpieza.mjs
//
// limpieza.jsonl: la primera línea lleva las listas y los límites; las demás, `[mensaje, texto JSON que llegó (null: sin
// datos), lo que devuelve su saneador]`, sin el tercero si se descarta. ritmo.json: 5.000 llamadas al RateLimiter.
// informe.jsonl: `[texto JSON de un perf_report, la línea que escribe server/perfReport.js]`, sin la segunda si se descarta.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BLOCKED_WHILE_DOWNED } from '../../server/connections.js';
import { HOST_EVENTS, PLAY_EVENTS } from '../../server/roomInputs.js';
import { perfReportLine, sanitizePerfReport } from '../../server/perfReport.js';
import { MAX_CLIENT_MESSAGE_BYTES, RATE_LIMITS, RateLimiter, sanitizers } from '../../server/validation.js';
import { createRNG } from '../../shared/math.js';
import { C2S } from '../../shared/protocol.js';
import { TEST_FIELD_COMMANDS } from '../../shared/testField.js';

const DATOS = fileURLToPath(new URL('../../rust/cocora-server/tests/data/', import.meta.url));
const SEMILLA = 7;
/** Cargas distintas por mensaje, como mucho. */
const POR_MENSAJE = 200;
const LLAMADAS = 5000;

const rng = createRNG(SEMILLA);
const uno = (lista) => lista[Math.floor(rng() * lista.length)];

/** Lo que puede venir en cualquier sitio de un mensaje roto o tramposo. */
const RAROS = [
  null, true, false, 0, -0, 1, -1, 1.5, 3, 7, 255, 256, 1e-7, -1.25e-9, 5e-324, 10000, 10000.5, -10001, 400, 400.5, 999.5, 1e20, 1e21, 1e300, 2 ** 32 + 7, 2 ** 53, -(2 ** 31),
  '', 'a', 'all', 'A', 'B', '3', 'x', 'X:1.5-k', '__proto__', 'constructor', 'hasOwnProperty', 'x'.repeat(24), 'x'.repeat(25), 'x'.repeat(40), 'x'.repeat(64), 'x'.repeat(65),
  'día 🎉 ñ', ' \t hola \u00a0\ufeff  mundo\n ', '\u0000\u007f\u0085\u200b\u202e\u2066', 'Ana\u0000\u202eBot', '\u212a', '😀'.repeat(200), '😀'.repeat(32), `${'\u200b'.repeat(255)}😀fin`,
  `${'\u200b'.repeat(639)}😀fin`, `${'a'.repeat(39)}😀fin`, 'á'.repeat(700), `${'a '.repeat(400)}`,
  [], [1], ['2v2'], [['small']], [1, 2, 3], {}, { x: 1 }, { x: 1, y: 2, z: 3 }, { $gt: 1 }
];

const PASO = { seq: 12, moveX: 0.5, moveZ: -1, yaw: 3.1, pitch: 0.2, buttons: 5 };
const V = { x: 1.5, y: 2, z: -3.25 };
const BOTS = { botDifficulty: 'hard', botCount: 3, aircraftType: 'ch47', mapId: 'carguero', timeOfDay: 'night', cloudiness: 'partly' };
const FICHA = 'aB3-_'.repeat(6) + 'zZ';
const EQUIPOS = {
  preset: 'custom', teamSize: 3, planeDrop: false, roundsToWin: 5, roundTimeSec: 300, friendlyFire: true, revive: false, reviveSec: 2, reviveHp: 60, weapons: 'smg', loot: true,
  startHp: 150, fillBots: false, botDifficulty: 'hard', zone: 'small', stormDelaySec: 60, stormCloseSec: 90, stormFinalRadius: 8, wildlife: true
};

/** Mensajes bien hechos: de aquí salen las demás cargas, cambiando un sitio a la vez. */
const VALIDOS = {
  // Los textos que se cortan por la mitad de un emoji van siempre, no al azar
  [C2S.JOIN_LOBBY]: [{ name: 'Ana' }, { name: `${'\u200b'.repeat(255)}😀fin` }, { name: '😀'.repeat(33) }, { name: 'Ana', resume: FICHA }, { name: 'Ana', resume: `${FICHA}x` }, { name: 'Ana', resume: `${FICHA.slice(1)}\n` }],
  [C2S.CONFIGURE_BOTS]: [BOTS, ...['cocora', 'malecon_rio', 'malecon', 'malecon_norte', 'pueblo_atomico'].map((mapId) => ({ mapId }))],
  [C2S.KICK_PLAYER]: [{ targetId: 'h2' }],
  [C2S.TRANSFER_HOST]: [{ targetId: 'h2' }],
  [C2S.PLAYER_EMOTE]: [{ id: 'salsa', seq: 40 }, { id: null, seq: 3 }, { id: 'salsa' }],
  [C2S.PLAYER_PING]: [{ kind: 'go', ...V, label: 'Casa' }, { kind: 'go', ...V, label: `${'a'.repeat(39)}😀fin` }, { kind: 'enemy', ...V }, { kind: 'clear' }],
  [C2S.TEST_FIELD_CMD]: [
    { cmd: 'vehiculo', args: ['Jeep', 3, 1e-7], at: V }, { cmd: 'tp', args: [1.5, -2.25e-8, 12345678, 0.000001] }, { cmd: 'tp', args: ['a', 'b', 'c', 'd', 'e'] }, { cmd: 'bot' },
    ...TEST_FIELD_COMMANDS.map((cmd) => ({ cmd, args: [] }))
  ],
  [C2S.DEV_SPAWN_VEHICLE]: [{ type: 'jeep', ride: true }],
  [C2S.DEV_TELEPORT]: [{ x: 10, z: -4999.5 }, { x: 5000, z: 0 }],
  [C2S.START_GAME]: [{ autoFillBots: true, practice: true, teams: true, resurgence: true, gunGame: true, testField: true, ...BOTS }, { resurgence: true }],
  [C2S.SET_TEAM]: [{ team: 'A' }, { team: null }],
  [C2S.MOVE_TEAM]: [{ targetId: 'h2', team: 'B' }, { targetId: 'h2', team: null }],
  [C2S.SET_TEAM_CONFIG]: [{ config: EQUIPOS }, { config: { preset: '2v2' } }],
  [C2S.SET_RESURGENCE_CONFIG]: [{ config: { teamSize: 3, durationSec: 900, weapons: 'smg', fillBots: false, botDifficulty: 'easy', mapId: 'carguero' } }],
  [C2S.SET_GUN_GAME_CONFIG]: [{ config: { players: 12, durationSec: 300, fillBots: false, botDifficulty: 'easy', mapId: 'carguero' } }],
  [C2S.TEAM_REVIVE]: [{ targetId: 'h2', active: true }],
  [C2S.PLAYER_INPUT]: [
    { ...V, yaw: 1, pitch: 0.5, animWalk: 0.3, onGround: true, isSliding: false, isCrouching: true, isVaulting: false, isSwimming: false, moveMode: 'crouch_walk', state: 'ground', steps: [PASO] },
    { yaw: 1, pitch: 0.5, steps: [PASO, { ...PASO, seq: 13 }, { ...PASO, seq: 0 }, null] },
    { steps: Array.from({ length: 12 }, (_, i) => ({ ...PASO, seq: i + 1 })) },
    { steps: Array.from({ length: 13 }, (_, i) => ({ ...PASO, seq: i + 1 })) },
    ...['vehicle', 'skydiving', 'parachuting', 'plane', 'swimming'].map((state) => ({ state }))
  ],
  [C2S.PLAYER_SLIDE]: [{ active: true }],
  [C2S.SET_WEAPON_SKINS]: [{ skins: { pistol: 'glb:makarov', fists: 'glb:knife_combat', smg: 'no-existe' } }],
  [C2S.SET_LOADOUT]: [{ character: 'novia', weapon: 'rifle', parachute: 'parachute_tactical', level: 12.5 }],
  [C2S.PLAYER_DETONATE]: [{}],
  [C2S.PLAYER_SELECT_THROWABLE]: [{ type: 'v2:granada-humo' }, { type: 'glb:landmine' }],
  [C2S.PLAYER_SHOOT]: [
    { origin: V, dir: { x: 0.3, y: -0.1, z: 0.9 }, viewTime: 1700000000123.5, cookMs: 900, target: V, lockId: 'veh_1', sup: true, alt: true, ads: true },
    { origin: V, dir: { x: 0, y: 0, z: 5 } }, { origin: V, dir: { x: 1e-7, y: 0, z: 0 } }, { origin: V, dir: V, target: null }
  ],
  [C2S.PLAYER_SWITCH_WEAPON]: [{ weapon: 'fists' }, { weapon: 'rifle' }],
  [C2S.PLAYER_HEAL]: [{ itemType: 'bandage' }, { itemType: 'medkit' }],
  [C2S.LOBBY_CHAT]: [{ text: 'hola' }, { text: `${'\u200b'.repeat(639)}😀fin` }, { text: 'a '.repeat(400) }],
  [C2S.PLAYER_PICKUP]: [{ lootId: 'loot_12' }],
  [C2S.VEHICLE_ENTER]: [{ vehicleId: 'veh_1' }],
  [C2S.VEHICLE_FLIP]: [{ vehicleId: 'veh_1' }],
  [C2S.CRATE_TAKE]: [{ lootId: 'loot_7', index: 2 }, { lootId: 'loot_7', index: 'all' }],
  [C2S.PLAYER_INTERACT_DOOR]: [{ doorId: 'door_1' }],
  [C2S.PLAYER_BREAK_WINDOW]: [{ windowId: 'window_1' }],
  [C2S.PLAYER_INTERACT_ATTRACTION]: [
    { attraction: 'ferris', action: 'enter', cabinIndex: 30 }, { attraction: 'carousel', action: 'exit' }, { attraction: 'bascule', action: 'raise', cabinIndex: 2 },
    { attraction: 'bascule', action: 'enter' }, { attraction: 'ferris', action: 'toggle_door' }, { attraction: 'bascule', action: 'toggle' }, { attraction: 'ferris', action: 'toggle' }
  ],
  [C2S.PICK_FRUIT]: [{ treeId: 3 }, { treeId: 100000 }],
  [C2S.SET_TIME_OF_DAY]: [{ timeOfDay: 'night' }],
  [C2S.DRONE_USE]: [{ type: 'atlas' }, { type: 'halcon' }],
  [C2S.DRONE_INPUT]: [{ mx: 0.5, mz: -2, up: 1, yaw: 3, pitch: -3 }],
  [C2S.DRONE_FIRE]: [{ weapon: 'missile', dir: V }, { weapon: 'gbu', dir: { x: 0, y: -1, z: 0 } }, { weapon: 'bt500', dir: V }]
};
const sinCaso = Object.keys(sanitizers).filter((ev) => !VALIDOS[ev]);
if (sinCaso.length) throw new Error(`mensajes con saneador y sin cargas: ${sinCaso.join(', ')}`);

/** Todos los sitios de un valor: `[]` es él mismo. */
function* sitios(v, ruta = []) {
  yield ruta;
  if (v === null || typeof v !== 'object') return;
  for (const k of Object.keys(v)) yield* sitios(v[k], [...ruta, k]);
}
/** Copia de `v` con lo de ese sitio cambiado, o quitado si `nuevo` es undefined. */
function cambiado(v, [k, ...resto], nuevo) {
  if (k === undefined) return nuevo;
  const copia = Array.isArray(v) ? [...v] : { ...v };
  copia[k] = cambiado(v[k], resto, nuevo);
  return copia;
}

// JSON.stringify pierde el signo de −0
const MENOS_CERO = '"\u2212 0"';
const enJson = (v) => JSON.stringify(v, (_, x) => (Object.is(x, -0) ? '\u2212 0' : typeof x === 'string' ? x.toWellFormed() : x))?.replaceAll(MENOS_CERO, '-0.0');

/** Los textos JSON que se prueban con un mensaje; null: sin datos. */
function cargas(ev) {
  const textos = new Set([null]);
  for (const v of VALIDOS[ev]) textos.add(enJson(v));
  for (const v of RAROS) textos.add(enJson(v));
  const todos = VALIDOS[ev].flatMap((v) => [...sitios(v)].filter((r) => r.length).map((ruta) => [v, ruta]));
  for (const [v, ruta] of todos) textos.add(enJson(cambiado(v, ruta, undefined)));
  for (let i = 0; textos.size < POR_MENSAJE && todos.length && i < POR_MENSAJE * 5; i++) {
    const [v, ruta] = uno(todos);
    textos.add(enJson(cambiado(v, ruta, uno(RAROS))));
  }
  // Un número entero también puede llegar escrito con punto
  textos.add(enJson(VALIDOS[ev][0]).replace(/:(\d+)([,}])/, ':$1.0$2'));
  return [...textos];
}

const lineas = [
  JSON.stringify({
    juego: PLAY_EVENTS, anfitrion: HOST_EVENTS, conSaneador: Object.keys(sanitizers), todos: Object.values(C2S), bloqueados: [...BLOCKED_WHILE_DOWNED], limites: RATE_LIMITS, maxBytes: MAX_CLIENT_MESSAGE_BYTES
  })
];
let descartados = 0;
for (const ev of Object.keys(VALIDOS)) {
  let pasan = 0;
  const textos = cargas(ev);
  for (const texto of textos) {
    const limpio = sanitizers[ev](texto === null ? undefined : JSON.parse(texto));
    if (limpio !== null) pasan++;
    else descartados++;
    const cabeza = `${JSON.stringify(ev)},${JSON.stringify(texto)}`;
    lineas.push(limpio === null ? `[${cabeza}]` : `[${cabeza},${enJson(limpio)}]`);
  }
  if (!pasan) throw new Error(`${ev}: ninguna carga pasa`);
}
mkdirSync(DATOS, { recursive: true });
const texto = lineas.join('\n') + '\n';
writeFileSync(`${DATOS}limpieza.jsonl`, texto);
console.log(`limpieza.jsonl: ${lineas.length - 1} cargas de ${Object.keys(VALIDOS).length} mensajes (${descartados} descartadas), ${(texto.length / 1048576).toFixed(2)} MB`);

// Ráfagas y pausas; `perf_report` no tiene límite
let ahora = 1_700_000_000_000;
const limitador = new RateLimiter(RATE_LIMITS, 1.5, () => ahora);
const eventos = [C2S.PLAYER_INPUT, C2S.PLAYER_SHOOT, C2S.JOIN_LOBBY, C2S.LOBBY_CHAT, C2S.PLAYER_PICKUP, C2S.PERF_REPORT];
const llamadas = [];
let pasan = '';
for (let i = 0; i < LLAMADAS; i++) {
  const espera = rng() < 0.5 ? 0 : rng() < 0.02 ? 1700 : Math.floor(rng() * 40);
  ahora += espera;
  const cual = Math.floor(rng() * eventos.length);
  llamadas.push([espera, cual]);
  pasan += limitador.allow(eventos[cual]) ? '1' : '0';
}
if (!/0{3}/.test(pasan) || !/1{3}/.test(pasan)) throw new Error('la serie no llega al límite o no se recupera');
writeFileSync(`${DATOS}ritmo.json`, JSON.stringify({ empieza: 1_700_000_000_000, eventos, llamadas, pasan }) + '\n');
console.log(`ritmo.json: ${LLAMADAS} llamadas, ${pasan.replaceAll('1', '').length} rechazadas`);

// Informes de ?perf: uno normal, cada campo con algo raro y mensajes que no lo son
const INFORME = {
  fps: 22, p50: 44.14, p95: 66.75, worst: 120.4, cpuMs: 31.2, cpu95: 48, gpuMs: null, hz: 120, cap: 30, parts: 'dibujo 18.2 · soldados 6.1', calls: 410, tris: 620,
  players: 9, scene: '718×332', canvas: '844×390', css: '844×390', dpr: 3, quality: 'movil', level: 'medio', governor: 'gpu 2/9 cpu 1/5', state: 'ground',
  gpu: 'Adreno (TM) 619', cores: 8, mem: 4, net: 'websocket 50/63 ms', tex: 250, heap: 210
};
const TEXTOS_INFORME = ['\u001b[31mrojo\nfalso [perf] otro', 'ñandú №5 ½ ² Ⅷ', 'नमस्ते e\u0301', '-_[]*+%×·/;:', `${'a'.repeat(15)}😀`, 'a'.repeat(5000)];
const informes = [
  INFORME, {}, ...RAROS,
  ...Object.keys(INFORME).flatMap((k) => [...RAROS, ...TEXTOS_INFORME, 0.05, 0.25, -0.04, 1e7 + 1].map((v) => ({ ...INFORME, [k]: v })))
];
const lineasInforme = informes.map((p) => {
  const limpio = sanitizePerfReport(p);
  return JSON.stringify(limpio ? [JSON.stringify(p), perfReportLine('Ana', limpio)] : [JSON.stringify(p)]);
});
writeFileSync(`${DATOS}informe.jsonl`, lineasInforme.join('\n') + '\n');
console.log(`informe.jsonl: ${informes.length} informes`);
