// tools/replay/readReports.mjs
// Lee lo que dejan los jugadores en el registro (lo escribe rust/cocora-server/src/registro.rs): las líneas MEDIDA, que arma
// client/js/net/wasmReport.js, y los avisos de client/js/core/errorLog.js. Decide tres criterios de la tabla de la fase 1
// (docs/MIGRACION_RUST.md): Predicción, Correcciones y FPS. Ante la duda no aprueba: un campo que falta nunca vale 0, una
// pestaña que se cayó no dejó su MEDIDA, y con el registro lleno o una línea ilegible no pasa nada.
//
//   node tools/replay/readReports.mjs logs/errores-AAAA-MM-DD.log --personas 7 [--desde HH:MM] [--hasta HH:MM]
//     [--corte "nombre@HH:MM:SS"]... [--explicado "nombre@HH:MM:SS"]...
//   node tools/replay/readReports.mjs logs/errores-AAAA-MM-DD.log --fps "nombre" [--desde HH:MM] [--hasta HH:MM]
//
// (`npm run informes -- …` es lo mismo, si npm no pierde el `--`: en PowerShell algunas versiones lo hacen.)
//
// Sale con 0 si pasa, con 1 si algo no pasa o faltan datos y con 2 por uso incorrecto o archivo que no existe.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** Cuando el registro pasa de esto, el servidor no escribe más en él (rust/cocora-server/src/registro.rs). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** Parte de los pasos que se admite que dé JS. */
const MAX_FALLBACK_SHARE = 0.001;
/** Correcciones por minuto que `wasm` puede pasar de `sombra`, en promedio de los mapas. */
const MAX_EXTRA_CORRECTIONS = 1;
/** Personas que hacen falta en cada modo de cada mapa: con una sola, la mediana es lo que le pasó a ella. */
const MIN_PEOPLE_PER_MAP = 2;
/** Minutos sumados entre ellas: en menos, unas pocas correcciones cambian mucho la cuenta por minuto. */
const MIN_MINUTES_PER_MAP = 5;
/** Parte del fpsP5 sin ?simwasm que debe conservarse con él. */
const MIN_FPS_SHARE = 0.95;
/** Modos que se miden contra la tabla; `js` es la referencia de la prueba de FPS. */
const MEASURED = ['wasm', 'sombra'];
/** Los mapas de las 5 partidas (docs/PRUEBA_LAN_RUST.md): Correcciones los pide todos y se avisa a quién le falta alguno. */
const SESSION_MAPS = ['cocora', 'malecon_rio', 'pueblo_atomico', 'carguero'];
const COLUMNS = ['minutos', 'pasos', 'fallbacks', 'fallas', 'distintos', 'protoTablas', 'protoDistintos', 'correcciones', 'pingP50', 'pingP99', 'fpsP5', 'transporte'];
/** Letras que se muestran del mensaje de un aviso. */
const MAX_MESSAGE = 120;
const USAGE = [
  'Uso: node tools/replay/readReports.mjs <registro> --personas N [--desde HH:MM] [--hasta HH:MM] [--corte "nombre@HH:MM:SS"]... [--explicado "nombre@HH:MM:SS"]...',
  '     node tools/replay/readReports.mjs <registro> --fps "nombre" [--desde HH:MM] [--hasta HH:MM]'
].join('\n');

const REPORT = 'MEDIDA';
const CRASH = 'CIERRE DE GOLPE';
/** La cabecera de una línea de un jugador. El nombre puede traer paréntesis: la dirección son los del final. */
const HEADER = /^\[(\d\d:\d\d:\d\d)\] (MEDIDA|CIERRE DE GOLPE|CONGELADO|GRÁFICA|ERROR) · (.*) \([^()]*\)(?: · (\d+) veces)?$/s;
/** Cómo empiezan las líneas que deciden: si una no encaja en HEADER, no se sabe qué decía. */
const HEADER_START = /^\[(\d\d:\d\d:\d\d)\] (MEDIDA|CIERRE DE GOLPE) · /;
/** El renglón con los campos, en las líneas de las que se leen. */
const FIELDS_LINE = { [REPORT]: /^ {4}modo: /, [CRASH]: /^ {4}(?:.* · )?haceSegundos: \d/ };

/** @typedef {{ kind: string, time: string, name: string, times: number, message: string, fields: Record<string, string> }} Report */

/**
 * Las líneas de los jugadores en un registro, en su orden: las MEDIDA (los campos quedan como texto), los demás avisos y
 * las cabeceras que no se entienden. Los renglones se separan solo por \n o \r\n, como los escribe el servidor: un U+2028
 * en un nombre no parte la línea.
 * @param {string} text
 * @returns {{ reports: Report[], notices: Report[], unreadable: Array<{ kind: string, time: string, line: string }> }}
 */
export function parseLog(text) {
  const reports = [];
  const notices = [];
  const unreadable = [];
  /** La entrada que se está leyendo: sus renglones van con sangría y el primero es el mensaje. */
  let current = null;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const header = HEADER.exec(line);
    const start = !header && HEADER_START.exec(line);
    if (header) {
      current = { kind: header[2], time: header[1], name: header[3], times: Number(header[4] ?? 1), message: '', fields: {} };
      (current.kind === REPORT ? reports : notices).push(current);
    } else if (start) {
      current = null;
      unreadable.push({ kind: start[2], time: start[1], line });
    } else if (!line.startsWith('    ')) {
      current = null;
    } else if (current) {
      current.message ||= line.trim();
      if (FIELDS_LINE[current.kind]?.test(line)) readFields(line, current.fields);
    }
  }
  return { reports, notices, unreadable };
}

/** Los campos de un renglón «clave: valor · clave: valor». */
function readFields(line, fields) {
  for (const pair of line.trim().split(' · ')) {
    const at = pair.indexOf(': ');
    if (at > 0) fields[pair.slice(0, at)] = pair.slice(at + 2);
  }
}

/** @param {string} text */
export const parseReports = (text) => parseLog(text).reports;

/** El número de un campo, o null si falta o no es un número de 0 en adelante (ninguna cuenta puede ser negativa). */
function num(report, key) {
  const value = report.fields[key];
  const n = value === undefined || value === '' ? NaN : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Lo que una línea `wasm` o `sombra` no cumple de Predicción.
 * @param {Report} report
 * @returns {string[]}
 */
export function lineProblems(report) {
  const { modo, proto } = report.fields;
  if (!MEASURED.includes(modo)) return ['falta modo (o no es js, wasm ni sombra)'];
  const problems = [];
  const check = (key, isOk, rule) => {
    const n = num(report, key);
    if (n === null) problems.push(`falta ${key}`);
    else if (!isOk(n)) problems.push(`${key} ${n} (${rule})`);
  };
  const steps = num(report, 'pasos');
  check('pasos', (n) => n > 0, 'debe ser más de 0');
  check('fallbacks', (n) => steps !== null && n <= steps * MAX_FALLBACK_SHARE, 'máximo el 0,1 % de pasos');
  check('fallas', (n) => n === 0, 'debe ser 0');
  if (modo === 'sombra') check('distintos', (n) => n === 0, 'debe ser 0');
  if (!proto) {
    problems.push('falta proto');
  } else if (proto !== 'js') {
    check('protoTablas', (n) => n > 0, 'debe ser más de 0');
    check('protoFallbacks', (n) => n === 0, 'debe ser 0');
    if (proto === 'sombra') check('protoDistintos', (n) => n === 0, 'debe ser 0');
  }
  return problems;
}

/** Por nombre, cuántas líneas dejó en cada modo medido y en cada mapa. */
function countByPerson(reports) {
  const counts = new Map();
  for (const { name, fields } of reports) {
    if (!counts.has(name)) counts.set(name, { wasm: 0, sombra: 0, maps: new Map(SESSION_MAPS.map((map) => [map, 0])) });
    const count = counts.get(name);
    if (MEASURED.includes(fields.modo)) count[fields.modo]++;
    if (fields.mapa) count.maps.set(fields.mapa, (count.maps.get(fields.mapa) ?? 0) + 1);
  }
  return counts;
}

/** Lo que dejó una persona. Que le falte un mapa no bloquea: pudo morir antes del minuto. */
function describeCounts(name, { wasm, sombra, maps }) {
  const missing = [...maps].filter(([, n]) => n === 0).map(([map]) => map);
  const warning = missing.length ? ` (AVISO: le falta ${missing.join(', ')})` : '';
  return `  ${name}: ${wasm} en wasm, ${sombra} en sombra; ${[...maps].map(([map, n]) => `${map} ${n}`).join(', ')}${warning}`;
}

const toSeconds = (time) => time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
const toTime = (seconds) => [seconds / 3600, (seconds / 60) % 60, seconds % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');

/**
 * Cuándo se cayó la pestaña (HH:MM:SS), o null si no se sabe o fue otro día. La línea lleva la hora en que la persona volvió
 * a entrar, y `haceSegundos`, cuánto hacía del último latido.
 * @param {Report} crash
 */
function crashTime(crash) {
  const ago = num(crash, 'haceSegundos');
  const seconds = ago === null ? -1 : toSeconds(crash.time) - ago;
  return seconds >= 0 ? toTime(seconds) : null;
}

/** @param {Report} crash */
function describeCrash(crash) {
  const at = crashTime(crash);
  const { mapa, estado } = crash.fields;
  const where = [mapa, estado].filter(Boolean).join(', ');
  return `${crash.time} ${crash.name}: ${CRASH} ${at ? `hacia las ${at}` : 'a una hora que no se sabe'}${where && ` (${where})`}`;
}

/** Los avisos de cada persona, uno por renglón. */
function describeNotices(notices) {
  if (notices.length === 0) return ['Otros avisos: ninguno.'];
  const byPerson = new Map();
  for (const notice of notices) byPerson.set(notice.name, [...(byPerson.get(notice.name) ?? []), notice]);
  return ['Otros avisos por persona:', ...[...byPerson].flatMap(([name, list]) => [
    `  ${name}`,
    ...list.map(({ time, kind, times, message }) => `    ${time} ${kind}${times > 1 ? ` (${times} veces)` : ''}: ${message.slice(0, MAX_MESSAGE)}`)
  ])];
}

/**
 * Por qué el registro no sirve para aprobar nada. El servidor deja de escribir, sin avisar, cuando el archivo ya pasó
 * de MAX_FILE_BYTES: hasta ese tamaño justo no ha rechazado ninguna línea; por encima, puede que sí.
 * @param {string} text
 * @param {Array<{ kind: string, line: string }>} unreadable las del rango pedido
 */
function logProblems(text, unreadable) {
  const problems = unreadable.map(({ kind, line }) => `línea ${kind} que no se entiende: ${line}`);
  if (Buffer.byteLength(text) > MAX_FILE_BYTES) problems.unshift('el registro se llenó: pueden faltar líneas');
  return problems;
}

/**
 * @param {Report[]} reports las líneas que no son `js`
 * @param {number} people cuántas personas jugaron
 * @param {Report[]} crashes los cierres de golpe sin explicar: esa persona pudo no dejar la línea que no pasaba
 * @param {string[]} blockers logProblems
 */
function judgePrediction(reports, people, crashes, blockers) {
  const problems = [...blockers, ...crashes.map(describeCrash)];
  for (const report of reports) {
    const found = lineProblems(report);
    if (found.length) problems.push(`${report.time} ${report.name}: ${found.join('; ')}`);
  }
  const counts = countByPerson(reports);
  let complete = 0;
  for (const [name, byMode] of counts) {
    const missing = MEASURED.filter((mode) => byMode[mode] === 0);
    if (missing.length === 0) complete++;
    else problems.push(`${name}: sin ninguna línea en ${missing.join(' ni en ')}`);
  }
  if (complete < people) problems.push(`solo ${complete} de ${people} personas tienen líneas en wasm y en sombra`);
  if (reports.length === 0) problems.push('no hay ninguna línea en wasm ni en sombra');
  return { ok: problems.length === 0, problems, counts };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

const decimal = (n) => n.toFixed(2).replace('.', ',');
/** Como mucho dos decimales («30», «2,5»). */
const round2 = (n) => String(Number(n.toFixed(2))).replace('.', ',');
/** Una resta de decimales puede dar 1,0000000000000002: se redondea antes de compararla con el límite. */
const clean = (n) => Number(n.toFixed(6));

/**
 * Las correcciones por minuto de un modo en un mapa: se suman las líneas de cada persona y se toma la mediana.
 * @param {Report[]} reports
 * @returns {{ people: number, minutes: number, median: number | null }} median: null sin nadie
 */
function measureCorrections(reports) {
  const sums = new Map();
  for (const report of reports) {
    const sum = sums.get(report.name) ?? { corrections: 0, minutes: 0 };
    sum.corrections += num(report, 'correcciones');
    sum.minutes += num(report, 'minutos');
    sums.set(report.name, sum);
  }
  const played = [...sums.values()].filter((s) => s.minutes > 0);
  return {
    people: played.length,
    minutes: played.reduce((total, s) => total + s.minutes, 0),
    median: played.length ? median(played.map((s) => s.corrections / s.minutes)) : null
  };
}

const isEnough = ({ people, minutes }) => people >= MIN_PEOPLE_PER_MAP && minutes >= MIN_MINUTES_PER_MAP;

/** @param {string} mode @param {ReturnType<typeof measureCorrections>} measure */
function describeMeasure(mode, measure) {
  if (measure.people === 0) return `sin datos en ${mode}`;
  const amount = `${plural(measure.people, 'persona', 'personas')}, ${round2(measure.minutes)} min`;
  if (isEnough(measure)) return `${mode} ${decimal(measure.median)} (${amount})`;
  return `pocos datos en ${mode}: ${amount} (mínimo ${MIN_PEOPLE_PER_MAP} personas y ${MIN_MINUTES_PER_MAP} min)`;
}

/**
 * Correcciones por minuto: en cada mapa se resta la mediana entre personas de `sombra` a la de `wasm`, y se promedian las
 * diferencias. Se compara dentro de cada mapa porque cada tipo de partida tiene las suyas: juntándolos, la mediana de un
 * modo caía en el tipo que ese grupo jugó en él, y no medía el WASM. Una diferencia negativa cuenta como 0, para que un
 * mapa no descuente el exceso de otro.
 * @param {Report[]} reports las líneas que no son `js`
 * @param {Set<Report>} cut las apartadas: no cuentan, pero su mapa sigue haciendo falta, como los de la sesión
 * @param {string[]} blockers logProblems
 */
function judgeCorrections(reports, cut, blockers) {
  const counted = reports.filter((r) => !cut.has(r));
  const isIncomplete = (r) => num(r, 'correcciones') === null || num(r, 'minutos') === null || !r.fields.mapa;
  const incomplete = counted.filter(isIncomplete);
  const lines = incomplete.map((r) => `  ${r.time} ${r.name}: falta correcciones, minutos o mapa`);
  const maps = new Set([...SESSION_MAPS, ...reports.map((r) => r.fields.mapa).filter(Boolean)]);
  /** Las correcciones de más de cada mapa con datos suficientes. */
  const extras = new Map();
  let isMissing = incomplete.length > 0;
  for (const map of maps) {
    const [wasm, shadow] = MEASURED.map((mode) => measureCorrections(counted.filter((r) => r.fields.mapa === map && r.fields.modo === mode && !isIncomplete(r))));
    let line = `  ${map}: ${describeMeasure('wasm', wasm)}, ${describeMeasure('sombra', shadow)}`;
    if (wasm.people === 0 || shadow.people === 0) isMissing = true;
    if (isEnough(wasm) && isEnough(shadow)) {
      const difference = clean(wasm.median - shadow.median);
      extras.set(map, Math.max(0, difference));
      line += `, diferencia ${decimal(difference)}${difference < 0 ? ' (cuenta como 0)' : ''}`;
    }
    lines.push(line);
  }
  const undecided = (why) => ({ ok: false, lines: [`Correcciones: ${why}`, ...lines] });
  if (blockers.length) return undecided('sin datos (no pasa): el registro no sirve: mira Predicción');
  const rule = `wasm menos sombra en cada mapa, en promedio como mucho ${MAX_EXTRA_CORRECTIONS}`;
  if (isMissing) return undecided(`sin datos (no pasa): ${rule}`);
  if (extras.size < maps.size) return undecided(`pocos datos (no pasa): ${rule}`);
  const average = clean([...extras.values()].reduce((sum, extra) => sum + extra, 0) / extras.size);
  const ok = average <= MAX_EXTRA_CORRECTIONS;
  if (ok) {
    for (const [map, extra] of extras) {
      if (extra > MAX_EXTRA_CORRECTIONS) lines.push(`  AVISO: ${map}: ${decimal(extra)} de más por minuto, aunque el promedio pasa`);
    }
  }
  return { ok, lines: [`Correcciones: ${ok ? 'PASA' : 'NO PASA'}: ${decimal(average)} de más por minuto (${rule})`, ...lines] };
}

/** Columnas alineadas; lo que no vino se ve como «-». */
function table(reports) {
  const rows = [['hora', 'persona', 'modo', 'mapa', ...COLUMNS]];
  for (const { time, name, fields } of reports) {
    rows.push([time, name, fields.modo ?? '-', fields.mapa ?? '-', ...COLUMNS.map((key) => fields[key] ?? '-')]);
  }
  const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => row[i].length)));
  return rows.map((row) => row.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd());
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Los caminos del `world_tick`: el campo `transporte` y cómo se escribe. Una línea sin el campo es de antes del canal UDP. */
const TRANSPORTS = [['udp', 'UDP'], ['ws', 'WebSocket']];
const transportOf = (report) => report.fields.transporte ?? 'ws';

/**
 * El ping y las correcciones de cada mapa, con los dos modos juntos: no deciden nada aquí. En la sesión cada mapa se juega en
 * un solo servidor, y así se comparan el de Node y el de Rust. Si en un mapa alguien usó el canal UDP, cada camino va aparte.
 * @param {Report[]} reports
 */
function describeMaps(reports) {
  const maps = [...new Set(reports.map((r) => r.fields.mapa).filter(Boolean))];
  return ['Por mapa (medianas):', ...maps.flatMap((map) => {
    const all = reports.filter((r) => r.fields.mapa === map);
    if (all.every((r) => transportOf(r) === 'ws')) return [describeMap(map, all)];
    return TRANSPORTS.map(([id, name]) => [`${map} por ${name}`, all.filter((r) => transportOf(r) === id)])
      .filter(([, lines]) => lines.length)
      .map(([title, lines]) => describeMap(title, lines));
  })];
}

/** @param {string} title @param {Report[]} lines */
function describeMap(title, lines) {
  const [p50, p99] = ['pingP50', 'pingP99'].map((key) => lines.map((r) => num(r, key)).filter((n) => n !== null));
  const ping = p50.length && p99.length ? `ping ${round2(median(p50))} ms, p99 ${round2(median(p99))} ms` : 'sin ping';
  const { people, minutes, median: perMinute } = measureCorrections(lines);
  const switches = lines.reduce((sum, r) => sum + (num(r, 'cambiosTransporte') ?? 0), 0);
  const amount = `(${plural(people, 'persona', 'personas')}, ${round2(minutes)} min${switches ? `; ${plural(switches, 'cambio', 'cambios')} de camino` : ''})`;
  return `  ${title}: ${ping}; ${perMinute === null ? 'sin' : decimal(perMinute)} correcciones por minuto ${amount}`;
}

/**
 * La prueba de FPS de una persona: su última línea `js` contra su última `wasm`, en calidad baja y en el mismo mapa.
 * @param {Report[]} reports
 * @param {string} name
 */
function judgeFps(reports, name) {
  const low = reports.filter((r) => r.name === name && r.fields.calidad === 'baja');
  const last = (mode) => low.filter((r) => r.fields.modo === mode).at(-1);
  const js = last('js');
  const wasm = last('wasm');
  const noData = (why) => ({ ok: false, output: [`FPS: sin datos (no pasa): ${why}`] });
  if (!js || !wasm) {
    const missing = [!js && 'js', !wasm && 'wasm'].filter(Boolean).join(' ni en ');
    return noData(`${name} no tiene línea en ${missing} con calidad baja en ese rango`);
  }
  const output = table([js, wasm]);
  const [base, measured] = [num(js, 'fpsP5'), num(wasm, 'fpsP5')];
  let result;
  const problems = lineProblems(wasm);
  // `modo: wasm` sale de la URL: sin esto, un WASM que no cargó compararía JS contra JS
  if (problems.length) result = noData(`la corrida wasm no vale: ${problems.join('; ')}`);
  else if (!js.fields.mapa || !wasm.fields.mapa) result = noData('falta mapa en una de las dos');
  else if (js.fields.mapa !== wasm.fields.mapa) result = noData(`las dos corridas son de mapas distintos (${js.fields.mapa} y ${wasm.fields.mapa})`);
  else if (base === null || measured === null || base <= 0) result = noData('falta fpsP5 en una de las dos');
  else {
    const ok = measured >= base * MIN_FPS_SHARE;
    result = { ok, output: [`FPS: ${ok ? 'PASA' : 'NO PASA'}: fpsP5 ${measured} con ?simwasm y ${base} sin él (mínimo el 95 %)`] };
  }
  return { ok: result.ok, output: [...output, '', ...result.output] };
}

/** «HH:MM» o «HH:MM:SS» a «HH:MM:SS»; `seconds` completa el primero. null si no es una hora. */
function clock(value, seconds) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(value);
  return m ? `${m[1]}:${m[2]}:${m[3] ?? seconds}` : null;
}

const usage = (why) => ({ code: 2, output: `${why}\n${USAGE}` });

/**
 * Las líneas de `reports` que nombran los valores «nombre@HH:MM:SS» de una opción. Si varias tienen la misma persona y
 * hora, la opción va una vez por línea: así nadie aparta una que no vio.
 * @param {string} option
 * @param {string[]} values
 * @param {Report[]} reports
 * @param {string} what qué líneas busca, para el mensaje
 * @returns {{ found: Set<Report>, error: string | null }}
 */
function pickLines(option, values, reports, what) {
  const found = new Set();
  const keys = values.map((value) => {
    const at = value.lastIndexOf('@');
    return at > 0 ? `${value.slice(0, at)}@${clock(value.slice(at + 1), '00')}` : '';
  });
  for (const [i, key] of keys.entries()) {
    const lines = reports.filter((r) => `${r.name}@${r.time}` === key);
    if (lines.length === 0) return { found, error: `${option} "${values[i]}" no corresponde a ninguna línea ${what} (persona y hora exactas de la línea).` };
    const times = keys.filter((k) => k === key).length;
    if (times !== lines.length) {
      return { found, error: `${option} "${values[i]}": hay ${plural(lines.length, 'línea', 'líneas')} con esa persona y hora, y la opción está ${plural(times, 'vez', 'veces')}. Ponla una vez por línea.` };
    }
    for (const line of lines) found.add(line);
  }
  return { found, error: null };
}

/** Cuántas líneas se declararon y cuáles, para revisar que sean las que se querían. */
function describePicked(title, reports) {
  if (reports.size === 0) return [`  ${title}.`];
  return [`  ${title}:`, ...[...reports].map((r) => `    ${r.time} ${r.name}, ${r.fields.mapa || 'sin mapa'}`)];
}

/**
 * @param {string[]} args los de la consola
 * @param {(file: string) => string | null} readText el contenido del registro, o null si no existe
 * @returns {{ code: number, output: string }}
 */
export function runReports(args, readText) {
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        desde: { type: 'string' },
        hasta: { type: 'string' },
        personas: { type: 'string' },
        fps: { type: 'string' },
        corte: { type: 'string', multiple: true },
        explicado: { type: 'string', multiple: true }
      }
    }));
  } catch (err) {
    return usage(err.message);
  }
  if (positionals.length !== 1) return usage('Falta el registro, o sobran argumentos.');
  const from = clock(values.desde ?? '00:00', '00');
  const to = clock(values.hasta ?? '23:59', '59');
  if (!from || !to || from > to) return usage('--desde y --hasta son horas HH:MM del mismo día, en orden.');
  const isFps = values.fps !== undefined;
  if (isFps && (values.personas !== undefined || values.corte || values.explicado)) return usage('--fps no va con --personas, --corte ni --explicado.');
  const people = Number(values.personas);
  if (!isFps && !(Number.isInteger(people) && people > 0)) return usage('--personas es cuántas personas jugaron.');
  const text = readText(positionals[0]);
  if (text === null) return { code: 2, output: `No existe ${positionals[0]}` };
  const inRange = (r) => r.time >= from && r.time <= to;
  const log = parseLog(text);
  const reports = log.reports.filter(inRange);
  const blockers = logProblems(text, log.unreadable.filter(inRange));

  if (isFps) {
    if (blockers.length) return { code: 1, output: ['FPS: sin datos (no pasa):', ...blockers.map((p) => `  ${p}`)].join('\n') };
    const result = judgeFps(reports, values.fps);
    return { code: result.ok ? 0 : 1, output: result.output.join('\n') };
  }

  const measured = reports.filter((r) => r.fields.modo !== 'js');
  const { found: cut, error: cutError } = pickLines('--corte', values.corte ?? [], measured, 'en wasm o en sombra');
  if (cutError) return usage(cutError);
  // Quien se cae en la última partida puede volver después de --hasta: cuenta la hora de la caída o la del aviso
  const notices = log.notices.filter((n) => inRange(n) || (n.kind === CRASH && inRange({ time: crashTime(n) ?? n.time })));
  const crashes = notices.filter((n) => n.kind === CRASH);
  const { found: explained, error: explainedError } = pickLines('--explicado', values.explicado ?? [], crashes, CRASH);
  if (explainedError) return usage(explainedError);
  const baseline = reports.length - measured.length;
  const prediction = judgePrediction(measured, people, crashes.filter((c) => !explained.has(c)), blockers);
  const corrections = judgeCorrections(measured, cut, blockers);
  const output = [
    ...table(reports),
    '',
    'Líneas por persona:',
    ...[...prediction.counts].map(([name, counts]) => describeCounts(name, counts)),
    `${plural(baseline, 'línea en js', 'líneas en js')} (prueba de FPS): no cuentan aquí.`,
    '',
    ...describeNotices(notices),
    '',
    `Predicción: ${prediction.ok ? 'PASA' : 'NO PASA'}`,
    ...prediction.problems.map((p) => `  ${p}`),
    ...describePicked(plural(explained.size, 'cierre de golpe explicado', 'cierres de golpe explicados'), explained),
    '',
    ...corrections.lines,
    ...describePicked(`${plural(cut.size, 'línea apartada', 'líneas apartadas')} por corte de conexión`, cut),
    '',
    ...describeMaps(measured.filter((r) => !cut.has(r)))
  ];
  return { code: prediction.ok && corrections.ok ? 0 : 1, output: output.join('\n') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { code, output } = runReports(process.argv.slice(2), (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null));
  console.log(output);
  process.exitCode = code;
}
