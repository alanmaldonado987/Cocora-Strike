// tools/rust/vectoresEquipos.mjs
// Vectores del modo Equipos en los mapas grandes (rust/cocora-sala, fase 3f de docs/MIGRACION_RUST.md): Node escribe en
// rust/cocora-sala/tests/data/ lo que dan estas funciones de server/room/teams.js, y `cargo test -p cocora-sala` lo compara.
//
// - `bases.txt`: teamZoneForMap y findTeamBases, en 200 semillas por mapa.
// - `orillas.txt`: reviveSpotFor y reviveStepSwims junto al agua. En las partidas grabadas nadie cae donde un bot tendría que
//   nadar para levantarlo.
//
//   node tools/rust/vectoresEquipos.mjs
//
// Líneas de `bases.txt`: `<mapa> <tamaño de la zona> <semilla> <distancia> <radio> <centro x z> <A x z> <B x z>`. De `orillas.txt`: `<mapa> <cuerpo
// x y z> <bot x y z> <seco | orilla x z | no> <1 si el próximo paso del bot hacia el cuerpo es nadando>`. Los números, en bits.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateMap } from '../../shared/map/mapRegistry.js';
import { createRNG, getRiverCenterWorldX } from '../../shared/math.js';
import { getSwimFloatY, getWaterDepthAt } from '../../shared/physics/collision.js';
import { ZONE_SIZES } from '../../shared/teamMode.js';
import { BOT_REVIVE_ARRIVE_SPEED, findTeamBases, teamsMethods, teamZoneForMap } from '../../server/room/teams.js';
import { bits } from './huellaValle.mjs';

const DATOS = fileURLToPath(new URL('../../rust/cocora-sala/tests/data/', import.meta.url));
const SEMILLA_DEL_MAPA = 7;
const CUANTAS = 200;
const PUNTOS = 6000;

/** Un punto cualquiera cerca de la orilla del río: en el Valle sigue su cauce; en el Malecón, el borde del mapa que da al agua. */
const junto = {
  cocora: (rng) => {
    const z = (rng() - 0.5) * 500;
    return { x: getRiverCenterWorldX(z) + (rng() - 0.5) * 40, z };
  },
  malecon_rio: (rng) => {
    const [cx, cz] = [(rng() - 0.5) * 1200, (rng() - 0.5) * 60];
    return { x: (cx - cz) / Math.SQRT2, z: (cx + cz) / Math.SQRT2 };
  }
};

/** Una línea de `orillas.txt`, o null si ni el cuerpo ni el bot tocan el agua. */
function orilla(map, mapId, rng) {
  const a = junto[mapId](rng);
  const angle = rng() * Math.PI * 2;
  const far = rng() * 2;
  const b = { x: a.x + Math.sin(angle) * far, z: a.z + Math.cos(angle) * far };
  if (getWaterDepthAt(map, a.x, a.z) <= 0 && getWaterDepthAt(map, b.x, b.z) <= 0) return null;
  const pies = (p) => ({ ...p, y: Math.max(map.getGroundHeightAt(p.x, p.z), getSwimFloatY(map, p.x, p.z)) });
  const [cuerpo, bot] = [pies(a), pies(b)];
  const puesto = teamsMethods.reviveSpotFor.call({ map }, { deathPos: cuerpo });
  const nada = teamsMethods.reviveStepSwims.call({ map }, bot, cuerpo, BOT_REVIVE_ARRIVE_SPEED);
  const donde = puesto ? (puesto.wet ? `orilla ${bits(puesto.x)} ${bits(puesto.z)}` : 'seco') : 'no';
  return `${mapId} ${[cuerpo, bot].flatMap((p) => [p.x, p.y, p.z].map(bits)).join(' ')} ${donde} ${Number(nada)}`;
}

const lineas = [];
const orillas = [];
for (const mapId of ['cocora', 'malecon_rio']) {
  const map = generateMap(SEMILLA_DEL_MAPA, mapId);
  const tamanos = Object.keys(ZONE_SIZES);
  for (let semilla = 0; semilla < CUANTAS; semilla++) {
    const tamano = tamanos[semilla % tamanos.length];
    const zona = teamZoneForMap(map, ZONE_SIZES[tamano]);
    const { center, A, B } = findTeamBases(map, createRNG(semilla), zona);
    const numeros = [zona.baseDistance, zona.radius, center.x, center.z, A.x, A.z, B.x, B.z];
    lineas.push(`${mapId} ${tamano} ${semilla} ${numeros.map(bits).join(' ')}`);
  }
  // De cada clase, unas cuantas: casi todo cae seco o en agua sin orilla cerca
  const faltan = { seco: 80, orilla: 80, no: 40 };
  const rng = createRNG(SEMILLA_DEL_MAPA);
  for (let i = 0; i < PUNTOS; i++) {
    const linea = orilla(map, mapId, rng);
    const clase = linea?.split(' ')[7];
    if (clase && faltan[clase]-- > 0) orillas.push(linea);
  }
}
mkdirSync(DATOS, { recursive: true });
writeFileSync(`${DATOS}bases.txt`, `${lineas.join('\n')}\n`);
writeFileSync(`${DATOS}orillas.txt`, `${orillas.join('\n')}\n`);
console.log(`${lineas.length} líneas en rust/cocora-sala/tests/data/bases.txt y ${orillas.length} en orillas.txt`);
process.exit(0);
