// client/js/ui/consoleCommands.js
// Comandos de la consola del juego (ui/devConsole.js, tecla F2 de fábrica). Aquí solo hay lógica, sin DOM: se lee la
// línea escrita, se busca el comando (por nombre o alias) y se ejecuta con lo que main.js le pasa en `deps`.
// Los comandos de sala usan los mismos mensajes que los botones del lobby: el servidor decide quién puede (anfitrión,
// práctica). Fuera del campo de pruebas la consola no da ventajas: los trucos (dios, tp, dar…) solo existen allí, y
// el servidor los rechaza en cualquier otra partida.

import { TEST_FIELD_ARG_RE, TEST_FIELD_GIVE, TEST_FIELD_CLEAR } from '../../../shared/testField.js';
import { TEST_FIELD_ZONES, findTestFieldZone, floorLabel } from '../../../shared/map/flatMap.js';
import { parseDevCommand, parseDroneCommand, parseTeleport, wantsRide } from './devVehicleWords.js';
import { VEHICLE_TYPES } from '../../../shared/vehicles.js';

/** Dificultades de los bots: lo que se escribe -> id del servidor (BOT_DIFFICULTIES de shared/config.js). */
export const BOT_DIFFICULTY_WORDS = Object.freeze({
  facil: 'easy',
  fácil: 'easy',
  easy: 'easy',
  normal: 'normal',
  dificil: 'hard',
  difícil: 'hard',
  hard: 'hard'
});
const BOT_DIFFICULTY_NAMES = { easy: 'fácil', normal: 'normal', hard: 'difícil' };

/** Modos que se pueden iniciar: lo que se escribe -> opciones de start_game (como los botones de ui/lobby.js). */
const START_MODES = Object.freeze({
  br: 'br',
  battle: 'br',
  solo: 'br',
  practica: 'practice',
  práctica: 'practice',
  practice: 'practice',
  equipos: 'teams',
  teams: 'teams'
});

/** Lo que se hace aparecer con `aparecer <qué>` -> comando del servidor. */
export const SPAWN_WORDS = Object.freeze({
  vehiculo: 'vehiculo',
  coche: 'vehiculo',
  bot: 'bot',
  bots: 'bot',
  animal: 'animal',
  fauna: 'animal',
  botin: 'botin',
  objeto: 'botin',
  caja: 'caja',
  airdrop: 'airdrop',
  suministros: 'airdrop'
});

/** Nombres cortos de los explosivos (EXPLOSIVES de shared/config.js). */
export const EXPLOSION_WORDS = Object.freeze({
  granada: 'v2:granada-fragmentacion',
  frag: 'v2:granada-fragmentacion',
  aturdidora: 'v2:granada-aturdidora',
  humo: 'v2:granada-humo',
  tubo: 'v2:bomba-tubo',
  mochila: 'v2:bomba-mochila',
  c4: 'v2:bomba-mochila',
  molotov: 'v2:molotov',
  mina: 'glb:landmine',
  cohete: 'rocket',
  rpg: 'rocket',
  misil: 'uav_missile',
  gbu12: 'uav_gbu12',
  bt500: 'uav_bt500',
  javelin: 'javelin'
});

/** Efectos visuales locales (sin daño) de `fx`. */
export const FX_WORDS = Object.freeze(['explosion', 'humo', 'fuego', 'aturdidora', 'impactos', 'chispas']);

/** Minúsculas y sin tildes (el servidor solo acepta [a-z0-9_:.-]). */
export const plainWord = (w) => String(w ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');

/** Bots como mucho en Battle Royale (rust/cocora-server/src/limpieza.rs recorta igual). */
export const MAX_CONSOLE_BOTS = 8;

/**
 * Parte una línea en palabras. Las comillas ("…" o '…') juntan un nombre con espacios.
 * @param {string} line
 * @returns {string[]}
 */
export function tokenize(line) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(line ?? '')))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/**
 * Línea -> { name, args }. Se ignora una barra inicial (/ayuda) y el nombre va en minúsculas. null si está vacía.
 * @param {string} line
 */
export function parseCommandLine(line) {
  const words = tokenize(String(line ?? '').trim().replace(/^\/+/, ''));
  if (!words.length) return null;
  return { name: words[0].toLowerCase(), args: words.slice(1) };
}

/**
 * Comando por nombre o alias.
 * @param {string} name
 * @param {ConsoleCommand[]} commands
 */
export function findCommand(name, commands) {
  const key = String(name || '').toLowerCase();
  return commands.find((c) => c.name === key || c.aliases?.includes(key)) || null;
}

/**
 * Nombres de comando que empiezan por `prefix` (para completar con Tab). Solo nombres, no alias.
 * @param {string} prefix
 * @param {ConsoleCommand[]} commands
 */
export function completeCommand(prefix, commands) {
  const p = String(prefix || '').toLowerCase().replace(/^\/+/, '');
  return commands.map((c) => c.name).filter((n) => n.startsWith(p)).sort();
}

/**
 * Ejecuta una línea. `out(texto, tipo)` escribe en la consola; tipo: 'info' | 'ok' | 'error'.
 * Un error del comando se muestra en la consola y no sale de aquí.
 * @param {string} line
 * @param {ConsoleCommand[]} commands
 * @param {(text: string, kind?: string) => void} out
 * @returns {boolean} false si no había comando o no existe
 */
export function runCommandLine(line, commands, out) {
  const parsed = parseCommandLine(line);
  if (!parsed) return false;
  const cmd = findCommand(parsed.name, commands);
  if (!cmd) {
    const near = completeCommand(parsed.name.slice(0, 2), commands);
    out(`Comando desconocido: «${parsed.name}».${near.length ? ` ¿Quisiste decir ${near.join(', ')}?` : ''} Escribe «ayuda».`, 'error');
    return false;
  }
  try {
    cmd.run(parsed.args, out, parsed.name);
  } catch (err) {
    out(err instanceof ConsoleError ? err.message : `Error en «${cmd.name}»: ${err?.message || err}`, 'error');
  }
  return true;
}

/** Error esperado de un comando (uso incorrecto, sin permiso): se muestra tal cual, sin «Error en…». */
export class ConsoleError extends Error {}

const fail = (msg) => {
  throw new ConsoleError(msg);
};

/** Número del argumento, o error con el uso del comando. */
function numberArg(raw, usage) {
  const n = Number(String(raw).replace(',', '.'));
  if (!Number.isFinite(n)) fail(`Valor no válido: «${raw}». Uso: ${usage}`);
  return n;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ON = new Set(['on', 'si', 'sí', '1', 'true', 'mostrar']);
const OFF = new Set(['off', 'no', '0', 'false', 'ocultar']);

/**
 * Jugador por nombre: igual (sin mayúsculas) o, si no, el único cuyo nombre empieza o contiene lo escrito.
 * @param {string} query
 * @param {ConsolePlayer[]} players
 */
export function findPlayerByName(query, players) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) fail('Falta el nombre del jugador.');
  const exact = players.filter((p) => p.name.toLowerCase() === q);
  if (exact.length === 1) return exact[0];
  const starts = players.filter((p) => p.name.toLowerCase().startsWith(q));
  const pool = starts.length ? starts : players.filter((p) => p.name.toLowerCase().includes(q));
  if (pool.length === 1) return pool[0];
  if (!pool.length) fail(`No hay ningún jugador llamado «${query}». Escribe «jugadores» para ver la lista.`);
  fail(`Hay varios jugadores con «${query}»: ${pool.map((p) => p.name).join(', ')}. Escribe el nombre completo.`);
  return null;
}

/**
 * @typedef {{ id: string, name: string, isBot?: boolean, alive?: boolean, kills?: number, host?: boolean, self?: boolean, team?: string|null }} ConsolePlayer
 * @typedef {{ name: string, aliases?: string[], usage: string, help: string, group: string,
 *   run: (args: string[], out: (text: string, kind?: string) => void, name?: string) => void }} ConsoleCommand
 */

/**
 * Lista de comandos. `deps` lo arma main.js (ajustes, red, jugador local, estado de la sala).
 * @param {{
 *   settings: { get: () => any, update: (patch: object) => void, fovMin: number, fovMax: number, fovBase: number },
 *   clear: () => void,
 *   getPosition: () => ({ x: number, y: number, z: number } | null),
 *   measurePing: (done: (ms?: number) => void) => boolean,
 *   listPlayers: () => ConsolePlayer[],
 *   toggleMute: () => boolean,
 *   qualityChoices: () => string[],
 *   currentQuality: () => string,
 *   setQuality: (choice: string) => void,
 *   toggleCamera: () => (string|null),
 *   sendChat: (text: string) => void,
 *   isHost: () => boolean,
 *   inLobby: () => boolean,
 *   isPractice: () => boolean,
 *   configureBots: (cfg: { botCount?: number, botDifficulty?: string }) => void,
 *   addBot: () => void,
 *   clearBots: () => void,
 *   startGame: (mode: 'br'|'practice'|'teams') => void,
 *   resetLobby: () => void,
 *   kick: (id: string) => void,
 *   transferHost: (id: string) => void,
 *   dummiesHere: () => void,
 *   devSpawnVehicle?: (type: string, ride: boolean) => void,
 *   devTeleport?: (x: number, z: number) => void,
 *   devGrantDrone?: (type: string) => void,
 *   startTestField?: () => void,
 *   inTestField?: () => boolean,
 *   testFieldCmd?: (cmd: string, args: string[]) => boolean,
 *   environment?: () => (null | { setTime: (n: string) => boolean, setFog: (d: number) => void, setClouds: (on: boolean) => void,
 *     reset: () => void, time: string, fog: number, clouds: boolean }),
 *   timePresets?: () => string[],
 *   fogPresets?: () => Record<string, number>,
 *   localFx?: (kind: string) => boolean,
 *   showcase?: () => any,
 *   showcaseCatalog?: () => Record<string, string[]>,
 *   showcaseEmotes?: () => string[],
 *   now?: () => number
 * }} deps
 * @returns {ConsoleCommand[]}
 */
export function createConsoleCommands(deps) {
  const now = deps.now || (() => performance.now());
  const needHost = () => {
    if (!deps.isHost()) fail('Solo el anfitrión de la sala puede usar este comando.');
  };
  const needLobby = () => {
    if (!deps.inLobby()) fail('Solo se puede en la sala, antes de empezar la partida.');
  };
  const inTestField = () => Boolean(deps.inTestField?.());
  const needTestField = () => {
    if (!inTestField()) fail('Solo en el campo de pruebas. El anfitrión a solas en la sala entra con «campo».');
  };
  const needEnvironment = () => {
    needTestField();
    const env = deps.environment?.();
    if (!env) fail('El control del entorno no está disponible.');
    return env;
  };
  const needShowcase = () => {
    needTestField();
    const sc = deps.showcase?.();
    if (!sc) fail('Las vitrinas no están disponibles.');
    return sc;
  };
  /** Envía un comando del campo al servidor; la respuesta llega a la consola (TEST_FIELD_REPLY). */
  const sendTest = (cmd, args, out) => {
    const clean = args.slice(0, 4).map(plainWord);
    const bad = clean.find((a) => !TEST_FIELD_ARG_RE.test(a));
    if (bad !== undefined) fail(`Valor no válido: «${bad}». Solo letras, números y _ : . -`);
    if (!deps.testFieldCmd?.(cmd, clean)) fail('Sin conexión con el servidor.');
    out(`→ ${cmd}${clean.length ? ' ' + clean.join(' ') : ''}`);
  };

  /** @type {ConsoleCommand[]} */
  const commands = [
    // ---------- Consola ----------
    {
      name: 'ayuda',
      aliases: ['help', '?', 'comandos'],
      usage: 'ayuda [comando]',
      help: 'Lista los comandos o explica uno.',
      group: 'Consola',
      run(args, out) {
        if (args[0]) {
          const cmd = findCommand(args[0], commands);
          if (!cmd) fail(`No existe el comando «${args[0]}».`);
          out(`${cmd.usage} — ${cmd.help}`);
          if (cmd.aliases?.length) out(`  También: ${cmd.aliases.join(', ')}`);
          return;
        }
        const groups = new Map();
        for (const c of commands) {
          if (!groups.has(c.group)) groups.set(c.group, []);
          groups.get(c.group).push(c);
        }
        for (const [group, list] of groups) {
          out(`— ${group} —`, 'ok');
          for (const c of list) out(`  ${c.usage.padEnd(30)} ${c.help}`);
        }
        out('↑/↓ recorren el historial, Tab completa el comando y Esc cierra la consola.');
      }
    },
    {
      name: 'limpiar',
      aliases: ['clear', 'cls'],
      usage: 'limpiar',
      help: 'Borra lo escrito en la consola.',
      group: 'Consola',
      run() {
        deps.clear();
      }
    },

    // ---------- Información ----------
    {
      name: 'pos',
      aliases: ['posicion', 'posición', 'coords'],
      usage: 'pos',
      help: 'Tu posición en el mapa (metros).',
      group: 'Información',
      run(_args, out) {
        const p = deps.getPosition();
        if (!p) fail('No estás en una partida.');
        out(`x ${p.x.toFixed(1)}   y ${p.y.toFixed(1)}   z ${p.z.toFixed(1)}`, 'ok');
      }
    },
    {
      name: 'ping',
      aliases: ['latencia'],
      usage: 'ping',
      help: 'Mide la latencia con el servidor.',
      group: 'Información',
      run(_args, out) {
        const t0 = now();
        const sent = deps.measurePing((ms = now() - t0) => out(`Respuesta del servidor en ${Math.round(ms)} ms`, 'ok'));
        if (!sent) fail('Sin conexión con el servidor.');
        out('Midiendo…');
      }
    },
    {
      name: 'jugadores',
      aliases: ['players', 'quien', 'quién', 'lista'],
      usage: 'jugadores',
      help: 'Quién está en la sala o en la partida.',
      group: 'Información',
      run(_args, out) {
        const list = deps.listPlayers();
        if (!list.length) fail('No hay jugadores todavía.');
        const humans = list.filter((p) => !p.isBot).length;
        out(`${list.length} jugadores (${humans} personas, ${list.length - humans} bots):`, 'ok');
        for (const p of list) {
          const tags = [p.self && 'tú', p.host && 'anfitrión', p.isBot && 'bot', p.team && `equipo ${p.team}`, p.alive === false && 'eliminado']
            .filter(Boolean)
            .join(', ');
          const kills = Number.isFinite(p.kills) ? `  ${p.kills} bajas` : '';
          out(`  ${p.name}${tags ? ` (${tags})` : ''}${kills}`);
        }
      }
    },

    // ---------- Ajustes ----------
    {
      name: 'fps',
      usage: 'fps [on|off]',
      help: 'Muestra u oculta el contador de FPS y ping.',
      group: 'Ajustes',
      run(args, out) {
        const word = String(args[0] || '').toLowerCase();
        const show = ON.has(word) ? true : OFF.has(word) ? false : !deps.settings.get().showFps;
        deps.settings.update({ showFps: show });
        out(`Contador de FPS ${show ? 'visible' : 'oculto'}.`, 'ok');
      }
    },
    {
      name: 'fov',
      usage: 'fov [grados]',
      help: 'Campo de visión en primera persona.',
      group: 'Ajustes',
      run(args, out) {
        const { fovMin, fovMax, fovBase } = deps.settings;
        if (args[0] === undefined) {
          out(`Campo de visión: ${fovBase + deps.settings.get().fov}° (de ${fovMin} a ${fovMax}).`);
          return;
        }
        const deg = Math.round(clamp(numberArg(args[0], 'fov [grados]'), fovMin, fovMax));
        deps.settings.update({ fov: deg - fovBase });
        out(`Campo de visión: ${deg}°.`, 'ok');
      }
    },
    {
      name: 'sens',
      aliases: ['sensibilidad'],
      usage: 'sens [0.2-3]',
      help: 'Sensibilidad del ratón.',
      group: 'Ajustes',
      run(args, out) {
        if (args[0] === undefined) {
          out(`Sensibilidad: ${deps.settings.get().sensitivity.toFixed(2)}.`);
          return;
        }
        const v = Math.round(clamp(numberArg(args[0], 'sens [0.2-3]'), 0.2, 3) * 100) / 100;
        deps.settings.update({ sensitivity: v });
        out(`Sensibilidad: ${v.toFixed(2)}.`, 'ok');
      }
    },
    {
      name: 'vol',
      aliases: ['volumen'],
      usage: 'vol [0-100]',
      help: 'Volumen general.',
      group: 'Ajustes',
      run(args, out) {
        if (args[0] === undefined) {
          out(`Volumen general: ${Math.round(deps.settings.get().volMaster * 100)} %.`);
          return;
        }
        const pct = Math.round(clamp(numberArg(String(args[0]).replace('%', ''), 'vol [0-100]'), 0, 100));
        deps.settings.update({ volMaster: pct / 100 });
        out(`Volumen general: ${pct} %.`, 'ok');
      }
    },
    {
      name: 'silencio',
      aliases: ['mute'],
      usage: 'silencio',
      help: 'Silencia o devuelve el audio.',
      group: 'Ajustes',
      run(_args, out) {
        out(deps.toggleMute() ? 'Audio silenciado.' : 'Audio activado.', 'ok');
      }
    },
    {
      name: 'calidad',
      aliases: ['quality'],
      usage: 'calidad [auto|baja|media|alta…]',
      help: 'Calidad gráfica (se aplica al momento).',
      group: 'Ajustes',
      run(args, out) {
        const choices = deps.qualityChoices();
        if (args[0] === undefined) {
          out(`Calidad actual: ${deps.currentQuality()}. Opciones: ${choices.join(', ')}.`);
          return;
        }
        const choice = String(args[0]).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
        if (!choices.includes(choice)) fail(`Calidad no válida: «${args[0]}». Opciones: ${choices.join(', ')}.`);
        deps.setQuality(choice);
        out(`Calidad: ${choice}.`, 'ok');
      }
    },
    {
      name: 'camara',
      aliases: ['cámara', 'cam', 'vista'],
      usage: 'camara',
      help: 'A pie, cambia entre primera y tercera persona; en el avión, entre cabina y vista exterior.',
      group: 'Ajustes',
      run(_args, out) {
        const mode = deps.toggleCamera();
        if (!mode) fail('Solo durante la partida.');
        out(mode === 'plane_exterior' ? 'Avión: vista exterior.' : mode === 'cabin_third' ? 'Avión: cabina.' : `Cámara: ${mode === 'first' ? 'primera' : 'tercera'} persona.`, 'ok');
      }
    },

    // ---------- Sala ----------
    {
      name: 'di',
      aliases: ['say', 'chat'],
      usage: 'di <mensaje>',
      help: 'Escribe en el chat (en Equipos, solo a tu bando).',
      group: 'Sala',
      run(args, out) {
        const text = args.join(' ').trim();
        if (!text) fail('Uso: di <mensaje>');
        deps.sendChat(text);
        out(`Enviado: ${text}`, 'ok');
      }
    },
    {
      name: 'bots',
      usage: 'bots [n] [facil|normal|dificil] | bots mas | bots quitar',
      help: 'Anfitrión: cuántos bots y de qué dificultad.',
      group: 'Sala',
      run(args, out) {
        needHost();
        needLobby();
        const first = String(args[0] ?? '').toLowerCase();
        if (!first) fail('Uso: bots [n] [facil|normal|dificil] | bots mas | bots quitar');
        if (['mas', 'más', '+', 'add'].includes(first)) {
          deps.addBot();
          out('Bot añadido.', 'ok');
          return;
        }
        if (['quitar', 'ninguno', 'clear', '-'].includes(first)) {
          deps.clearBots();
          out('Bots quitados.', 'ok');
          return;
        }
        /** @type {{ botCount?: number, botDifficulty?: string }} */
        const cfg = {};
        for (const word of args.map((a) => String(a).toLowerCase())) {
          if (BOT_DIFFICULTY_WORDS[word]) cfg.botDifficulty = BOT_DIFFICULTY_WORDS[word];
          else cfg.botCount = Math.round(clamp(numberArg(word, 'bots [n] [facil|normal|dificil]'), 0, MAX_CONSOLE_BOTS));
        }
        deps.configureBots(cfg);
        const parts = [];
        if (cfg.botCount !== undefined) parts.push(`${cfg.botCount} bots`);
        if (cfg.botDifficulty) parts.push(`dificultad ${BOT_DIFFICULTY_NAMES[cfg.botDifficulty]}`);
        out(`Bots: ${parts.join(', ')}.`, 'ok');
      }
    },
    {
      name: 'iniciar',
      aliases: ['start', 'jugar'],
      usage: 'iniciar [br|practica|equipos]',
      help: 'Anfitrión: empieza la partida (Battle Royale por defecto).',
      group: 'Sala',
      run(args, out) {
        needHost();
        needLobby();
        const word = String(args[0] || 'br').toLowerCase();
        const mode = START_MODES[word];
        if (!mode) fail(`Modo no válido: «${args[0]}». Opciones: br, practica, equipos.`);
        deps.startGame(/** @type {'br'|'practice'|'teams'} */ (mode));
        out(`Iniciando ${mode === 'br' ? 'Battle Royale' : mode === 'practice' ? 'Práctica' : 'Equipos'}…`, 'ok');
      }
    },
    {
      name: 'sala',
      aliases: ['lobby'],
      usage: 'sala',
      help: 'Anfitrión: termina la partida y vuelve todos a la sala.',
      group: 'Sala',
      run(_args, out) {
        needHost();
        if (deps.inLobby()) fail('Ya estáis en la sala.');
        deps.resetLobby();
        out('Volviendo a la sala…', 'ok');
      }
    },
    {
      name: 'expulsar',
      aliases: ['kick'],
      usage: 'expulsar <nombre>',
      help: 'Anfitrión: echa a un jugador de la sala.',
      group: 'Sala',
      run(args, out) {
        needHost();
        const target = findPlayerByName(args.join(' '), deps.listPlayers().filter((p) => !p.self && !p.isBot));
        deps.kick(target.id);
        out(`Expulsando a ${target.name}…`, 'ok');
      }
    },
    {
      name: 'anfitrion',
      aliases: ['anfitrión', 'host'],
      usage: 'anfitrion <nombre>',
      help: 'Anfitrión: cede el mando de la sala a otro jugador.',
      group: 'Sala',
      run(args, out) {
        needHost();
        const target = findPlayerByName(args.join(' '), deps.listPlayers().filter((p) => !p.self && !p.isBot));
        deps.transferHost(target.id);
        out(`${target.name} es ahora el anfitrión.`, 'ok');
      }
    },
    {
      name: 'munecos',
      aliases: ['muñecos', 'dummies'],
      usage: 'munecos [tiro]',
      help: 'Práctica y campo: pone los muñecos de tiro delante de ti (o de vuelta al polígono).',
      group: 'Sala',
      run(args, out) {
        if (inTestField()) {
          sendTest('munecos', args.slice(0, 1), out);
          return;
        }
        if (!deps.isPractice()) fail('Solo en una partida de Práctica o en el campo de pruebas.');
        deps.dummiesHere();
        out('Muñecos colocados delante de ti.', 'ok');
      }
    },

    {
      name: 'vehiculo',
      aliases: ['vehículo', 'heli', 'helicoptero', 'helicóptero', 'carro', 'auto', 'moto', 'bici', 'bicicleta'],
      usage: 'vehiculo <heli|carro [taxi|spark|tesla|swift|hummer]|moto [akt|gixxer|gsxr|boxer]|bici> [subir]',
      help: 'Práctica y campo: un vehículo delante de ti («subir» para montarte de una vez). También «heli», «carro spark», «moto gixxer».',
      group: 'Sala',
      run(args, out, name = 'vehiculo') {
        const word = plainWord(name);
        const text = (word === 'vehiculo' ? args : [name, ...args]).join(' ');
        const raw = plainWord(args[0]);
        const type = word === 'vehiculo' && VEHICLE_TYPES[raw] ? raw : parseDevCommand(text);
        if (!type) fail('Uso: vehiculo <heli|carro [taxi|spark|tesla|swift|hummer]|moto [akt|gixxer|gsxr|boxer]|bici> [subir]');
        if (inTestField()) {
          sendTest('vehiculo', [type], out);
          return;
        }
        if (!deps.isPractice() || !deps.devSpawnVehicle) fail('Solo en una partida de Práctica o en el campo de pruebas.');
        const ride = wantsRide(text);
        deps.devSpawnVehicle(type, ride);
        out(ride ? 'Vehículo listo: ya vas montado.' : 'Vehículo en camino: míralo delante de ti.', 'ok');
      }
    },

    {
      name: 'dron',
      aliases: ['drone'],
      usage: 'dron [halcon|atlas]',
      help: 'Práctica y campo: el dron guardado (Halcón por defecto), listo para J / K.',
      group: 'Sala',
      run(args, out) {
        const type = parseDroneCommand(['dron', ...args].join(' '));
        if (!type) fail('Uso: dron [halcon|atlas]');
        if (!deps.isPractice() || !deps.devGrantDrone) fail('Solo en una partida de Práctica o en el campo de pruebas.');
        deps.devGrantDrone(type);
        out('Dron guardado: J el Atlas, K el Halcón.', 'ok');
      }
    },

    // ---------- Campo de pruebas ----------
    {
      name: 'campo',
      aliases: ['pruebas', 'testfield'],
      usage: 'campo',
      help: 'Anfitrión a solas en la sala: entra al campo de pruebas (mapa plano).',
      group: 'Campo de pruebas',
      run(_args, out) {
        if (!deps.startTestField) fail('El campo de pruebas no está disponible.');
        if (inTestField()) fail('Ya estás en el campo de pruebas. «sala» vuelve a la sala.');
        needHost();
        needLobby();
        const others = deps.listPlayers().filter((p) => !p.self && !p.isBot);
        if (others.length) fail('El campo de pruebas es solo para el anfitrión a solas: hay más personas en la sala.');
        deps.startTestField();
        out('Entrando al campo de pruebas… Entra a la torre: el ascensor y las consolas de cada piso se usan con [E].', 'ok');
      }
    },
    {
      name: 'aparecer',
      aliases: ['spawn', 'crear'],
      usage: 'aparecer <vehiculo|bot|animal|botin|caja|airdrop> …',
      help: 'Campo: hace aparecer algo donde apuntas (o delante de ti).',
      group: 'Campo de pruebas',
      run(args, out) {
        needTestField();
        const what = SPAWN_WORDS[plainWord(args[0])];
        if (!what) {
          fail('Uso: aparecer vehiculo <tipo> | bot [n] [pasivo] | animal <especie> | botin <tipo> [variante] | caja | airdrop');
        }
        sendTest(what, args.slice(1), out);
      }
    },
    {
      name: 'explosion',
      aliases: ['explosión', 'boom'],
      usage: 'explosion [granada|humo|molotov|mina|cohete|misil|javelin…]',
      help: 'Campo: detona un explosivo real (hace daño) donde apuntas.',
      group: 'Campo de pruebas',
      run(args, out) {
        needTestField();
        const word = plainWord(args[0] || 'granada');
        const type = EXPLOSION_WORDS[word] || word;
        sendTest('explosion', [type], out);
      }
    },
    {
      name: 'dificultad',
      usage: 'dificultad <facil|normal|dificil>',
      help: 'Campo: dificultad de los bots que aparecen.',
      group: 'Campo de pruebas',
      run(args, out) {
        needTestField();
        if (!args[0]) fail('Uso: dificultad <facil|normal|dificil>');
        sendTest('dificultad', [args[0]], out);
      }
    },
    {
      name: 'dios',
      aliases: ['god', 'inmortal'],
      usage: 'dios [on|off]',
      help: 'Campo: no recibes daño.',
      group: 'Campo de pruebas',
      run(args, out) {
        needTestField();
        const w = plainWord(args[0]);
        sendTest('dios', [ON.has(w) ? 'on' : OFF.has(w) ? 'off' : 'cambiar'], out);
      }
    },
    {
      name: 'vida',
      aliases: ['hp', 'salud'],
      usage: 'vida <1-1000>',
      help: 'Campo: fija tu vida (más de 100 sube el máximo).',
      group: 'Campo de pruebas',
      run(args, out) {
        needTestField();
        const n = Math.round(numberArg(args[0] ?? '', 'vida <1-1000>'));
        if (n < 1 || n > 1000) fail('Uso: vida <1-1000>');
        sendTest('vida', [String(n)], out);
      }
    },
    {
      name: 'dar',
      aliases: ['give'],
      usage: `dar <${TEST_FIELD_GIVE.join('|')}>`,
      help: 'Campo: te da chaleco, escudo, curas o un dron al momento.',
      group: 'Campo de pruebas',
      run(args, out) {
        needTestField();
        const w = plainWord(args[0]);
        if (!TEST_FIELD_GIVE.includes(w)) fail(`Uso: dar <${TEST_FIELD_GIVE.join('|')}>`);
        sendTest('dar', [w], out);
      }
    },
    {
      name: 'tp',
      aliases: ['teleport', 'ir'],
      usage: 'tp <piso> | tp <x> <z>',
      help: `Campo: teletransporte (como el ascensor). Pisos: ${Object.keys(TEST_FIELD_ZONES).join(', ')} o su número. En la Práctica: lugares del Gran Malecón.`,
      group: 'Campo de pruebas',
      run(args, out) {
        // En la Práctica (fuera del campo): lugares del Gran Malecón o «ir <x> <z>» (ui/devVehicleWords.js)
        if (!inTestField() && deps.isPractice() && deps.devTeleport) {
          const at = parseTeleport(['ir', ...args].join(' '));
          if (!at) fail('Uso: ir <central|norte|plaza|sur|campiña|batiente|aleta|fin> o ir <x> <z>');
          deps.devTeleport(at[0], at[1]);
          out('Teletransportado.', 'ok');
          return;
        }
        needTestField();
        if (!args.length) {
          out('Pisos de la torre:', 'ok');
          for (const [key, z] of Object.entries(TEST_FIELD_ZONES)) out(`  ${key.padEnd(12)} ${floorLabel(key).padEnd(7)} ${z.name}`);
          return;
        }
        if (args.length >= 2) {
          const x = Math.round(numberArg(args[0], 'tp <x> <z>'));
          const z = Math.round(numberArg(args[1], 'tp <x> <z>'));
          sendTest('tp', [String(x), String(z)], out);
          return;
        }
        const zone = findTestFieldZone(plainWord(args[0]));
        if (!zone) fail(`Piso no válido. Opciones: ${Object.keys(TEST_FIELD_ZONES).join(', ')}.`);
        sendTest('tp', [zone], out);
      }
    },
    {
      name: 'tormenta',
      aliases: ['storm'],
      usage: 'tormenta <on|off>',
      help: 'Campo: activa la tormenta (se cierra por fases) o la apaga.',
      group: 'Campo de pruebas',
      run(args, out) {
        needTestField();
        const w = plainWord(args[0]);
        if (!ON.has(w) && !OFF.has(w)) fail('Uso: tormenta <on|off>');
        sendTest('tormenta', [ON.has(w) ? 'on' : 'off'], out);
      }
    },
    {
      name: 'quitar',
      aliases: ['remove', 'borrar'],
      usage: `quitar [${TEST_FIELD_CLEAR.join('|')}]`,
      help: 'Campo: retira lo que hiciste aparecer (todo por defecto).',
      group: 'Campo de pruebas',
      run(args, out) {
        needTestField();
        const w = plainWord(args[0] || 'todo');
        if (!TEST_FIELD_CLEAR.includes(w)) fail(`Uso: quitar [${TEST_FIELD_CLEAR.join('|')}]`);
        sendTest('quitar', [w], out);
      }
    },
    {
      name: 'reiniciar',
      aliases: ['reset'],
      usage: 'reiniciar',
      help: 'Campo: rehace el campo (casas, muñecos, vehículos de la pista).',
      group: 'Campo de pruebas',
      run(_args, out) {
        needTestField();
        sendTest('reiniciar', [], out);
      }
    },
    {
      name: 'hora',
      aliases: ['tiempo', 'dia', 'día'],
      usage: 'hora <amanecer|mediodia|atardecer|nublado|noche|normal>',
      help: 'Campo: hora del día (solo en tu pantalla).',
      group: 'Campo de pruebas',
      run(args, out) {
        const env = needEnvironment();
        const presets = deps.timePresets ? deps.timePresets() : [];
        if (!args[0]) {
          out(`Hora: ${env.time}. Opciones: ${presets.join(', ')}, normal.`);
          return;
        }
        const w = plainWord(args[0]);
        if (w === 'normal') {
          env.reset();
          out('Entorno como en el juego.', 'ok');
          return;
        }
        if (!env.setTime(w)) fail(`Hora no válida. Opciones: ${presets.join(', ')}, normal.`);
        out(`Hora: ${w}.`, 'ok');
      }
    },
    {
      name: 'niebla',
      aliases: ['fog'],
      usage: 'niebla <no|baja|media|alta|densa|0-0.08>',
      help: 'Campo: densidad de la niebla (solo en tu pantalla).',
      group: 'Campo de pruebas',
      run(args, out) {
        const env = needEnvironment();
        const presets = deps.fogPresets ? deps.fogPresets() : {};
        if (!args[0]) {
          out(`Niebla: ${env.fog}. Opciones: ${Object.keys(presets).join(', ')} o un número.`);
          return;
        }
        const w = plainWord(args[0]);
        const d = presets[w] ?? numberArg(w, 'niebla <no|baja|media|alta|densa|0-0.08>');
        env.setFog(d);
        out(`Niebla: ${env.fog}.`, 'ok');
      }
    },
    {
      name: 'nubes',
      aliases: ['clouds'],
      usage: 'nubes [on|off]',
      help: 'Campo: muestra u oculta las nubes.',
      group: 'Campo de pruebas',
      run(args, out) {
        const env = needEnvironment();
        const w = plainWord(args[0]);
        const show = ON.has(w) ? true : OFF.has(w) ? false : !env.clouds;
        env.setClouds(show);
        out(`Nubes ${show ? 'visibles' : 'ocultas'}.`, 'ok');
      }
    },
    {
      name: 'fx',
      aliases: ['efecto'],
      usage: `fx <${FX_WORDS.join('|')}>`,
      help: 'Campo: efecto visual sin daño donde apuntas (solo en tu pantalla).',
      group: 'Campo de pruebas',
      run(args, out) {
        needTestField();
        const w = plainWord(args[0]);
        if (!FX_WORDS.includes(w)) fail(`Uso: fx <${FX_WORDS.join('|')}>`);
        if (!deps.localFx?.(w)) fail('No se pudo mostrar el efecto (¿estás mirando al suelo?).');
        out(`Efecto «${w}».`, 'ok');
      }
    },
    {
      name: 'vitrina',
      aliases: ['vitrinas', 'showcase'],
      usage: 'vitrina [<n> <tipo> <id> [variante|arma] [baile] | <n> giro|escala|baile <valor> | quitar [n] | catalogo <tipo>]',
      help: 'Campo: elige qué modelo mostrar en cada una de las 12 vitrinas.',
      group: 'Campo de pruebas',
      run(args, out) {
        const sc = needShowcase();
        const catalog = deps.showcaseCatalog ? deps.showcaseCatalog() : {};
        const first = plainWord(args[0]);
        if (!first) {
          out(`Vitrinas (1-${sc.count}). Tipos: ${Object.keys(catalog).join(', ')}. «vitrina catalogo <tipo>» lista los modelos.`, 'ok');
          sc.list().forEach((s, i) => {
            const desc = s ? `${s.type} ${s.id}${s.variant ? ` (${s.variant})` : ''}${s.emote ? ` bailando ${s.emote}` : ''}${s.spin === false ? ', quieta' : ''}` : '— vacía —';
            out(`  ${String(i + 1).padStart(2)}  ${desc}`);
          });
          return;
        }
        if (first === 'catalogo' || first === 'lista') {
          const type = plainWord(args[1]);
          if (!catalog[type]) fail(`Tipo no válido. Opciones: ${Object.keys(catalog).join(', ')}.`);
          out(`${type}: ${catalog[type].join(', ')}`);
          if (type === 'personaje' && deps.showcaseEmotes) out(`Bailes: ${deps.showcaseEmotes().join(', ')}`);
          return;
        }
        if (first === 'quitar' || first === 'vaciar') {
          if (!args[1] || plainWord(args[1]) === 'todas') {
            sc.clear();
            out('Vitrinas vacías.', 'ok');
            return;
          }
          const i = vitrinaIndex(args[1], sc.count);
          sc.clear(i);
          out(`Vitrina ${i + 1} vacía.`, 'ok');
          return;
        }
        const i = vitrinaIndex(args[0], sc.count);
        const second = plainWord(args[1]);
        if (second === 'quitar' || second === 'vaciar') {
          sc.clear(i);
          out(`Vitrina ${i + 1} vacía.`, 'ok');
          return;
        }
        if (second === 'giro' || second === 'girar') {
          const w = plainWord(args[2]);
          const cur = sc.list()[i];
          if (!cur) fail(`La vitrina ${i + 1} está vacía.`);
          const spin = ON.has(w) ? true : OFF.has(w) ? false : cur.spin === false;
          sc.patch(i, { spin });
          out(`Vitrina ${i + 1}: ${spin ? 'girando' : 'quieta'}.`, 'ok');
          return;
        }
        if (second === 'escala' || second === 'tamano') {
          const v = clamp(numberArg(args[2] ?? '', 'vitrina <n> escala <0.1-10>'), 0.1, 10);
          if (!sc.patch(i, { scale: v })) fail(`La vitrina ${i + 1} está vacía.`);
          out(`Vitrina ${i + 1}: escala ${v}.`, 'ok');
          return;
        }
        if (second === 'baile' || second === 'emote') {
          const cur = sc.list()[i];
          if (!cur || cur.type !== 'personaje') fail(`La vitrina ${i + 1} no tiene un personaje.`);
          const emote = args[2] ? String(args[2]).toLowerCase() : '';
          if (emote && deps.showcaseEmotes && !deps.showcaseEmotes().includes(emote)) fail(`Baile no válido. Opciones: ${deps.showcaseEmotes().join(', ')}.`);
          sc.patch(i, { emote });
          out(`Vitrina ${i + 1}: ${emote ? `baila ${emote}` : 'sin baile'}.`, 'ok');
          return;
        }
        if (!catalog[second]) fail(`Tipo no válido. Opciones: ${Object.keys(catalog).join(', ')}.`);
        const id = String(args[2] ?? '');
        if (!id) fail(`Falta el modelo. «vitrina catalogo ${second}» lista los que hay.`);
        const found = catalog[second].find((c) => c.toLowerCase() === id.toLowerCase());
        if (!found) fail(`No hay ${second} «${id}». «vitrina catalogo ${second}» lista los que hay.`);
        const spec = { type: second, id: found, variant: args[3] ? String(args[3]) : '', emote: args[4] ? String(args[4]).toLowerCase() : '', spin: true };
        if (!sc.set(i, spec)) fail(`No se pudo poner ${second} «${found}»${spec.variant ? ` (${spec.variant})` : ''}.`);
        out(`Vitrina ${i + 1}: ${second} ${found}${spec.variant ? ` (${spec.variant})` : ''}.`, 'ok');
      }
    },
    {
      name: 'cinematica',
      aliases: ['cin', 'cine'],
      usage: 'cinematica <intro|extraccion|parar>',
      help: 'Prueba una cinemática 3D en el mapa actual (solo en tu pantalla).',
      group: 'Depuración',
      run(args, out) {
        if (!deps.triggerCinematic) fail('Las cinemáticas no están conectadas en esta vista.');
        const mode = plainWord(args[0]);
        if (!['intro', 'extraccion', 'parar', 'stop'].includes(mode)) fail('Uso: cinematica <intro|extraccion|parar>');
        const res = deps.triggerCinematic(mode === 'stop' ? 'parar' : mode);
        if (!res?.ok) fail(res?.reason || `No se pudo iniciar la cinemática «${mode}».`);
        out(res.message || `Cinemática «${mode}» iniciada.`, 'ok');
      }
    }
  ];
  return commands;
}

/** «3» -> 2 (las vitrinas se numeran desde 1). */
function vitrinaIndex(raw, count) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > count) fail(`Número de vitrina no válido: «${raw}» (1-${count}).`);
  return n - 1;
}
