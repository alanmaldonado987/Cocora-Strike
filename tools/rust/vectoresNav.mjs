// tools/rust/vectoresNav.mjs
// Vectores de la navegación de los bots (rust/cocora-bots, fase 2d de docs/MIGRACION_RUST.md): Node escribe en
// rust/cocora-bots/tests/data/nav.txt lo que dan server/nav/navGeometry.js, la malla de Recast, computeNavPath y
// BotCrowd en los escenarios pequeños, en el Valle y en el Gran Malecón, y `cargo test -p cocora-bots` lo compara.
//
//   node tools/rust/vectoresNav.mjs [--traza]
//
// Líneas: `geometria <mapa> <semilla> <sha posiciones> <sha índices>`; `malla <mapa> <semilla> <sha>` (una por geometría
// distinta); `punto <mapa> <x y z>` (sitios de la malla, en bits); `rutas <mapa> <bloque> <sha>`, de RUTAS_BLOQUE rutas
// entre puntos seguidos; `multitud <mapa> <bloque> <sha>`, de TICKS_BLOQUE ticks de BOTS bots que caminan a donde les dicen,
// con empujones, bloqueos, ausencias y objetivos fuera de la malla. Con --traza, cada ruta y cada tick quedan en
// tests/data/trazas/nav.txt (fuera de git) y la prueba dice cuál es el primero distinto.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { init as initRecast, exportNavMesh, importNavMesh, NavMeshQuery } from '@recast-navigation/core';
import { generateTiledNavMesh } from '@recast-navigation/generators';
import { generateMap } from '../../shared/map/mapRegistry.js';
import { createRNG } from '../../shared/math.js';
import { dcos, dsin } from '../../shared/detMath.js';
import { buildNavConfig, buildNavGeometry, navAgentFor } from '../../server/nav/navGeometry.js';
import { computeNavPath } from '../../server/nav/navService.js';
import { BotCrowd } from '../../server/nav/botCrowd.js';
import { bits, shaLineas } from './huellaValle.mjs';

const DATOS = fileURLToPath(new URL('../../rust/cocora-bots/tests/data/', import.meta.url));
const SEMILLAS = [0, 7, 12345, 202699, 4294967295];
/** Semillas de cada mapa: en el Valle cada una da otra malla, y armarla tarda más de 3 s; la del Malecón es una sola. */
const MAPAS = { pueblo_atomico: SEMILLAS, carguero: SEMILLAS, cocora: [7, 202699], malecon_rio: [7] };
/** Hasta dónde (m desde el centro) se buscan puntos: el Pueblo está en el centro de un marco de 640 m. */
const ALCANCE = { pueblo_atomico: 60, carguero: 60, cocora: 300, malecon_rio: 700 };
const PUNTOS = 301;
const RUTAS_BLOQUE = 30;
const BOTS = 8;
const TICKS = 2000;
const TICKS_BLOQUE = 100;
const TICK_MS = 50;

const hs = (/** @type {number[]} */ v) => v.map(bits).join(' ');
const sha = (/** @type {ArrayBufferView} */ a) => createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex');

/** Sitios de la malla al azar, en cualquier piso. */
function puntosDe(query, positions, alcance, rng) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], positions[i]);
    hi[i % 3] = Math.max(hi[i % 3], positions[i]);
  }
  const area = (i) => (i === 1 ? [lo[1], hi[1]] : [Math.max(lo[i], -alcance), Math.min(hi[i], alcance)]);
  const puntos = [];
  while (puntos.length < PUNTOS) {
    const [x, y, z] = [0, 1, 2].map((i) => area(i)[0] + rng() * (area(i)[1] - area(i)[0]));
    const r = query.findNearestPoly({ x, y, z }, { halfExtents: { x: 2, y: 2, z: 2 } });
    if (r.success && r.nearestRef) puntos.push({ x: r.nearestPoint.x, y: r.nearestPoint.y, z: r.nearestPoint.z });
  }
  return puntos;
}

/** Igual en rust/cocora-bots/tests/nav_paridad.rs (`recorrido`): si cambias uno, cambia el otro. */
function recorrido(nav, puntos) {
  const crowd = new BotCrowd(nav);
  const rng = createRNG(99);
  const bots = Array.from({ length: BOTS }, (_, i) => ({ id: `b${i}`, ...puntos[i], goal: puntos[100 + i], max: 6, away: 0, frozen: 0 }));
  const dt = TICK_MS / 1000;
  const lineas = [];
  for (let t = 0; t < TICKS; t++) {
    const now = 1000 + t * TICK_MS;
    const partes = [];
    for (const b of bots) {
      const r = rng();
      const pick = puntos[Math.floor(rng() * PUNTOS)];
      if (r < 0.003) b.away = 10; // muerto o nadando: su agente se quita
      else if (r < 0.007) b.x += 2.5; // empujón
      else if (r < 0.010) b.frozen = 12; // algo que no está en la malla lo frena
      else if (r < 0.012) b.frozen = 60;
      else if (r < 0.018) b.goal = pick;
      else if (r < 0.020) b.goal = { x: pick.x, y: pick.y + 30, z: pick.z }; // inalcanzable
      else if (r < 0.022) b.y += 6; // en un techo
      else if (r < 0.030) b.max = b.max === 6 ? 3.6 : 6;
      if (b.away > 0) {
        b.away--;
        partes.push('-');
        continue;
      }
      const s = crowd.steer(b, b.goal, b.max, now);
      partes.push(s ? `${hs([s.yaw, s.speed])} ${s.blocked ? 1 : 0}` : 'x');
      const e = crowd.entries.get(b.id);
      if (e) b.y = e.agent.position().y;
      if (b.frozen > 0) b.frozen--;
      else if (s) {
        b.x += dsin(s.yaw) * s.speed * dt;
        b.z += dcos(s.yaw) * s.speed * dt;
      } else Object.assign(b, { x: pick.x, y: pick.y, z: pick.z }); // sin malla: aparece en otro lado
    }
    crowd.update(dt, now);
    for (const b of bots) {
      const e = crowd.entries.get(b.id);
      if (!e) {
        partes.push('sin');
        continue;
      }
      const p = e.agent.position();
      const v = e.agent.velocity();
      partes.push(`${e.agent.state()} ${e.agent.raw.targetState} ${hs([p.x, p.y, p.z, v.x, v.y, v.z])} ${e.stuckTicks} ${e.idleTicks}`);
    }
    lineas.push(`${t} ${partes.join(' ')}`);
  }
  const { stats } = crowd;
  if (Object.values(stats).some((n) => n < 3)) throw new Error(`el recorrido no pasa por todo: ${JSON.stringify(stats)}`);
  crowd.destroy();
  return { lineas, stats };
}

/** `lineas` en bloques de `n`, cada uno con su SHA-256. */
function* bloques(nombre, mapId, lineas, n) {
  for (let i = 0; i < lineas.length; i += n) yield `${nombre} ${mapId} ${i / n} ${shaLineas(lineas.slice(i, i + n))}`;
}

await initRecast();
const salida = [];
const traza = [];
for (const [mapId, semillas] of Object.entries(MAPAS)) {
  const vistas = new Set();
  let nav = null;
  let puntos = [];
  for (const semilla of semillas) {
    const map = generateMap(semilla, mapId);
    const geo = buildNavGeometry(map);
    const firma = `${sha(geo.positions)} ${sha(geo.indices)}`;
    salida.push(`geometria ${mapId} ${semilla} ${firma}`);
    if (vistas.has(firma)) continue;
    vistas.add(firma);
    const r = generateTiledNavMesh(geo.positions, geo.indices, buildNavConfig(navAgentFor(map)));
    if (!r.success) throw new Error(r.error);
    const malla = exportNavMesh(r.navMesh);
    salida.push(`malla ${mapId} ${semilla} ${sha(malla)}`);
    if (nav) continue;
    const { navMesh } = importNavMesh(malla);
    nav = { seed: semilla, navMesh, query: new NavMeshQuery(navMesh) };
    puntos = puntosDe(nav.query, geo.positions, ALCANCE[mapId], createRNG(5));
  }
  for (const p of puntos) salida.push(`punto ${mapId} ${hs([p.x, p.y, p.z])}`);
  const rutas = puntos.slice(1).map((hasta, i) => {
    const ruta = computeNavPath(nav, puntos[i], hasta);
    return `${i} ${ruta ? hs(ruta.flatMap((p) => [p.x, p.y, p.z])) : 'sin ruta'}`;
  });
  const { lineas, stats } = recorrido(nav, puntos);
  salida.push(...bloques('rutas', mapId, rutas, RUTAS_BLOQUE), ...bloques('multitud', mapId, lineas, TICKS_BLOQUE));
  traza.push(...rutas.map((l) => `rutas ${mapId} ${l}`), ...lineas.map((l) => `multitud ${mapId} ${l}`));
  console.log(`${mapId}: ${vistas.size} geometrías, ${rutas.filter((l) => !l.endsWith('sin ruta')).length} de ${rutas.length} rutas, ${JSON.stringify(stats)}`);
}
mkdirSync(`${DATOS}trazas`, { recursive: true });
writeFileSync(`${DATOS}nav.txt`, `${salida.join('\n')}\n`);
if (process.argv.includes('--traza')) writeFileSync(`${DATOS}trazas/nav.txt`, `${traza.join('\n')}\n`);
console.log(`nav.txt: ${salida.length} líneas`);
process.exit(0);
