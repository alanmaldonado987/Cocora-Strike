// test/helpers/casosRed.mjs
// Las peticiones con las que se comparó el servidor de Rust con el de Node: el panel de administración y el registro de
// errores. Lo que contestó Node está en test/fixtures/respuestasNode.json, congelado antes de borrarlo, y lo comparan
// test/rustServidorAdmin.test.js y test/rustServidorRegistro.test.js. Lo que sale de un archivo de panel/ se anota con su
// nombre: editar el panel no cambia lo congelado.

import { readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const PANEL = path.join(ROOT, 'panel');
const FIXTURE = path.join(ROOT, 'test', 'fixtures', 'respuestasNode.json');

/** Lo que contestó Node. @returns {{ panel: any[][], apagado: any[][], proxy: any[][], registro: Record<string, { statuses: number[], text: string }> }} */
export const nodeAnswers = () => JSON.parse(readFileSync(FIXTURE, 'utf8'));

// ── El panel ────────────────────────────────────────────────────────────────────────────────────────────

const FORM = 'application/x-www-form-urlencoded';
export const JSON_TYPE = 'application/json';

/** Una petición tal cual. from: desde qué dirección de este equipo. */
export function request(base, url, { method = 'GET', type, body, cookie, headers = {}, from } = {}) {
  const more = { ...(type && { 'content-type': type }), ...(cookie && { cookie }), ...(body != null && { 'content-length': Buffer.byteLength(body) }) };
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: new URL(base).port, path: url, method, headers: { ...more, ...headers }, localAddress: from }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => resolve({ status: res.statusCode, h: res.headers, body: Buffer.concat(parts).toString() }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

export const login = (base, password, more = {}) =>
  request(base, '/admin/login', { method: 'POST', type: FORM, body: new URLSearchParams({ user: 'admin', password }).toString(), ...more });

/** @returns {Promise<string>} la cookie de una sesión nueva */
export const enter = async (base, password, more) => (await login(base, password, more)).h['set-cookie'][0].split(';')[0];

const HEADERS = ['cache-control', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'content-security-policy', 'location', 'content-type'];
const secretless = (text) => text.replace(/cocora_admin=[\w-]{43}/, 'cocora_admin=FICHA').replace(/Expires=(?!Thu, 01 Jan 1970)[^;]+GMT/, 'Expires=FECHA');

/** El cuerpo, o de qué archivo del panel sale y con qué aviso. */
function named(body) {
  const notice = /<div class="banner error">.*?<\/div>/.exec(body)?.[0] ?? '';
  for (const file of ['index.html', 'login.html', 'panel.css', 'panel.js', 'ui.css', 'web.js']) {
    const text = readFileSync(path.join(PANEL, file), 'utf8');
    if (body === text) return { archivo: file };
    if (body === text.replace('<!--ERROR-->', notice)) return { archivo: file, aviso: notice };
  }
  return body;
}

/** Lo que se compara de una respuesta. De los errores que arma Express, solo su estado; de una redirección no se lee el cuerpo. */
function essence({ status, h, body }, own = true) {
  const cookie = h['set-cookie']?.map(secretless) ?? null;
  if (!own) return { status, cookie };
  const seen = Object.fromEntries(HEADERS.map((k) => [k, h[k]?.replace('UTF-8', 'utf-8').replace('json; charset=utf-8', 'json') ?? null]));
  return h.location ? { status, cookie, ...seen, 'content-type': null } : { status, cookie, ...seen, body: named(body) };
}

/** Todo el panel, con sesión y sin ella. @returns {Promise<any[][]>} una fila por petición: [cuál, lo que contestó] */
export async function askPanel(base, password) {
  const rows = [];
  const ask = async (url, options = {}, own = true) => {
    const { method = 'GET', type = '', body = '', cookie } = options;
    const sent = body.length > 40 ? `${body.length} bytes` : body;
    rows.push([[method, url, type, sent, cookie ? 'con sesión' : ''].filter(Boolean).join(' '), essence(await request(base, url, options), own)]);
  };
  const change = { method: 'POST', type: JSON_TYPE, body: '{}' };
  for (const url of ['/admin', '/admin?x=1', '/admin/', '/admin/login', '/admin/login?error=1', '/admin/login?error=2', '/admin/login?error=7', '/admin/ui.css', '/admin/panel.js', '/admin/api/state', '/admin/api/nada', '/admin/nada']) await ask(url);
  await ask('/admin/api/logging', change);
  await ask('/admin/login', { method: 'POST', type: FORM, body: 'user=admin' });
  await ask('/admin/login', { method: 'POST', type: JSON_TYPE, body: '{"user":"admin"}' });
  await ask('/admin/login', { method: 'POST', type: FORM, body: `user=${'a'.repeat(5000)}` }, false);
  const cookie = await enter(base, password);
  rows.push(['la entrada y su cookie', essence(await login(base, password))]);
  for (const url of ['/admin/', '/admin/index.html', '/admin/panel.js', '/admin/panel.css', '/admin/web.js', '/admin/ui.css', '/admin/login']) await ask(url, { cookie });
  for (const url of ['/admin/nada', '/admin/..%2findex.js', '/admin/..%5cindex.js']) await ask(url, { cookie }, false);
  await ask('/admin/api/logging', { cookie, ...change });
  await ask('/admin/api/clear-log', { cookie, ...change });
  await ask('/admin/api/logging', { cookie, method: 'POST', type: FORM, body: 'logConnections=false' });
  await ask('/admin/api/clear-log', { cookie, method: 'POST' });
  await ask('/admin/api/logging', { cookie, ...change, body: '{' }, false);
  await ask('/admin/api/logging', { cookie, ...change, body: `{"x":"${'a'.repeat(5000)}"}` }, false);
  await ask('/admin/logout', { cookie, method: 'POST' });
  await ask('/admin/api/state', { cookie });
  return rows;
}

/** Sin ADMIN_PASSWORD. */
export async function askDisabled(base) {
  const rows = [];
  for (const url of ['/admin', '/admin/', '/admin/login', '/admin/api/state']) rows.push([url, essence(await request(base, url))]);
  return rows;
}

/** Detrás de un proxy, con ADMIN_ALLOWED_IPS de PROXY_IPS. */
export const PROXY_IPS = '10.0.0.0/8, 203.0.113.7';
export const via = (ip, proto = 'http') => ({ headers: { 'x-forwarded-for': `${ip}, 192.168.0.1`, 'x-forwarded-proto': proto } });
export async function askBehindProxy(base, password) {
  const rows = [];
  for (const more of [{}, via('10.9.9.9'), via('203.0.113.7', 'https'), via('203.0.113.8', 'https')]) {
    rows.push([JSON.stringify(more), essence(await login(base, password, more))]);
  }
  return rows;
}

// ── El registro de errores ──────────────────────────────────────────────────────────────────────────────

const MEASURE = { modo: 'wasm', proto: 'wasm', mapa: 'carguero', minutos: 5.2, pasos: 18720, fallbacks: 0, fallas: 0, protoTablas: 6000, protoFallbacks: 0, correcciones: 12, correccionesMin: 2.31, fpsP5: 58.5, calidad: 'baja' };
const measure = (jugador, more) => ({ kind: 'medida', message: 'Informe de partida', ctx: { ...MEASURE, ...more, jugador }, agent: 'Mozilla/5.0 (Prueba)' });

/** Avisos buenos, raros y tramposos. Cada servidor acepta 20 por minuto. */
export const NOTICES = [
  measure('Ana', {}),
  measure('Beto', { modo: 'sombra', distintos: 0, protoDistintos: 0, transporte: 'udp', cambiosTransporte: 2 }),
  { kind: 'cierre', message: 'Se cerró', ctx: { jugador: 'Ana (la 2)', haceSegundos: 40, mapa: 'carguero', apuntando: true, cubierto: false } },
  { kind: 'congelado', message: 'Se congeló 3 s', count: 1 },
  { kind: 'grafica', message: 'WebGL perdido', count: 7, stack: 'a\nb\n\u001b[2Jc', agent: 'x\ny' },
  // Fingir otra línea: por el mensaje, el nombre, una clave, un valor y el navegador
  { kind: 'error', message: 'roto\n[20:00:00] MEDIDA · Falso (1.2.3.4)\r\n    modo: wasm', ctx: { jugador: 'Eva\n[20:00:01] MEDIDA · Falso (1.2.3.4)', 'k\nz': 'v\n[20:00:02] MEDIDA · x (y)' }, agent: 'a\n[20:00:03] MEDIDA · x (y)' },
  { kind: 'error', message: `\u0001 a \u0002 b${'\u0007'.repeat(3)}c\t\td \u0085 `, stack: '\ufeff  con espacios \n\n', ctx: { jugador: ' \u0001 ', a: ' \u0001\u0002 x ' } },
  { kind: 'error', message: '😀'.repeat(900), stack: '😀'.repeat(1600), agent: `${'a'.repeat(199)}😀`, ctx: { jugador: `${'b'.repeat(99)}😀`, [`${'c'.repeat(23)}😀`]: '' } }
];
export const NUMBERS = [
  { kind: 'error', message: 'números', count: 3.0, stack: 12.5, agent: 7, ctx: { cero: 0, menos: -0, medio: 0.5, chico: 1e-7, casi: 0.000001234, grande: 1e21, entero: 123456789012345680000, largo: 0.1 + 0.2, ['9'.repeat(30)]: 1 } },
  { kind: 'error', message: 'cuentas', count: 1e12 },
  { kind: 'error', message: 'cuentas', count: -4 },
  { kind: 'error', message: 'cuentas', count: 2.5, stack: null, agent: null },
  { kind: 'error', message: 'cuentas', count: '3', stack: ['x', 'y'], agent: { a: 1 }, ctx: ['no'] },
  { kind: 'error', message: 'booleanos', stack: true, agent: false, ctx: { a: null, b: { c: 1 }, d: [1], e: 'sí' } },
  { kind: 'error', message: 'muchos datos', ctx: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i])) },
  { kind: 'error', message: 5 },
  { kind: 'constructor', message: 'x' },
  { kind: 'error', message: ' \n ' },
  [1],
  null,
  'texto'
];

/** Manda los avisos, uno tras otro. @returns {Promise<number[]>} lo que contestó a cada uno */
export async function postNotices(url, notices) {
  const statuses = [];
  for (const body of notices) {
    statuses.push((await fetch(`${url}/api/client-error`, { method: 'POST', headers: { 'content-type': JSON_TYPE }, body: JSON.stringify(body) })).status);
  }
  return statuses;
}

/** El registro con la misma hora en cada línea. */
export const sameHour = (text) => text.replace(/^\[\d\d:\d\d:\d\d\] /gm, '[20:10:00] ');
