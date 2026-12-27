// Saca de OpenStreetMap (tools/colombia/castillo_osm.json) la planta del Castillo San Felipe de Barajas y escribe
// shared/map/scenarios/castillo.data.js. Coordenadas de planta [x, n]: x al este y n al norte, en metros, centradas en
// el predio (en el mundo, z = −n). Datos © colaboradores de OpenStreetMap (ODbL).
// Uso: node tools/colombia/castillo_datos.mjs
import fs from 'node:fs';

const osm = JSON.parse(fs.readFileSync(new URL('./castillo_osm.json', import.meta.url), 'utf8'));
const CX = -22, CN = 54;                       // centro del predio en el marco del archivo
const way = (id) => osm.find((w) => w.id === String(id)).pts.map(([x, n]) => [+(x - CX).toFixed(1), +(n - CN).toFixed(1)]);
const area2 = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a; };
const ccw = (r) => {
  const o = r.slice();
  if (Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) < 0.01) o.pop();
  if (area2(o) < 0) o.reverse();
  return o;
};
const rings = {
  site: ccw(way(49551791)),                     // predio: pie del cerro
  t1: ccw(way(669458617).slice(2)),             // recinto bajo (sin el espolón de la rampa de acceso)
  orange: ccw(way(462964519).slice(0, 4)),      // plataforma intermedia del suroeste
  teal: ccw(way(462964522)),                    // batería del norte
  purple: ccw(way(462964521)),                  // plataforma alta que rodea el bonete
  bonete: ccw(way(462964524)),                  // castillo original, en la cima
  block: ccw(way(462964509))                    // plataforma pequeña del sur
};
let out = '// shared/map/scenarios/castillo.data.js\n// GENERADO por tools/colombia/castillo_datos.mjs: no editar a mano.\n// Planta del Castillo San Felipe de Barajas (Cartagena) sacada de OpenStreetMap, © sus colaboradores (ODbL).\n// Anillos en planta [x, n] (x al este, n al norte; en el mundo z = −n), antihorarios, en metros.\n\n';
out += `export const CASTILLO_RINGS = Object.freeze(${JSON.stringify(rings).replace(/"(\w+)":/g, '\n  $1: ').replace(/\}$/, '\n}')});\n`;
fs.writeFileSync(new URL('../../shared/map/scenarios/castillo.data.js', import.meta.url), out);
for (const [k, r] of Object.entries(rings)) console.log(k, r.length, 'x', Math.min(...r.map((p) => p[0])), Math.max(...r.map((p) => p[0])), 'n', Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[1])));
