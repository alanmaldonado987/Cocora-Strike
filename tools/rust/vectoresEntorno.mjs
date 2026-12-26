// tools/rust/vectoresEntorno.mjs
// Vectores del lector de .env (rust/cocora-server/src/entorno.rs): lo que saca `parseEnv` de Node, el de
// process.loadEnvFile en server/index.js, de cada texto. Una línea JSON por caso: { texto, pares }.
// No se vuelven a sacar en el CI: dependen de la versión de Node (estos son de la 24), no de este repositorio.
//
//   node tools/rust/vectoresEntorno.mjs   → rust/cocora-server/tests/data/entorno.jsonl

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const SALIDA = fileURLToPath(new URL('../../rust/cocora-server/tests/data/entorno.jsonl', import.meta.url));
const EJEMPLO = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const BOM = '\uFEFF';
const conCrlf = (texto) => texto.replace(/\n/g, '\r\n');

const TEXTOS = [
  EJEMPLO,
  conCrlf(EJEMPLO),
  BOM + EJEMPLO,
  BOM + conCrlf(EJEMPLO),
  '',
  '\n\n\n',
  '   \n\t\n',
  'PORT=3100',
  'PORT=3100\n',
  'PORT=3100\r\nHOST=0.0.0.0\r\n',
  `${BOM}PORT=3100\r\nHOST=0.0.0.0\r\n`,
  '  PORT  =  3100  \n',
  '\tPORT\t=\t3100\t\n',
  'A=\nB=2',
  'A=',
  'A=   \nB=2',
  'A=1\nA=2\n',
  'A="con espacios"\nB=\'simples\'\nC=`invertidas`',
  'A="  bordes  "\nB=\'  bordes  \'',
  'A=""\nB=\'\'\nC=3',
  'A=uno # comentario\nB=dos#pegado\n#C=3\nD=4',
  'A="uno # dentro" # fuera\nB=\'dos#dentro\'#fuera',
  '# solo un comentario',
  '# comentario con = igual\nA=1',
  '   # comentario con sangría\nA=1',
  'export A=1\nexport   B="2"\nexportC=3',
  'A=b=c=d\nURL=https://juego.ejemplo/?a=1&b=2',
  'A="primera\\nsegunda"\nB=\'primera\\nsegunda\'\nC=primera\\nsegunda',
  'A="varias\nlíneas"\nB=2',
  'A="sin cerrar\nB=2',
  'A=\'sin cerrar\nB=2\nC=3',
  'A="con \\"escape\\""\nB=2',
  'A="con \'simples\' dentro"\nB=\'con "dobles" dentro\'',
  'A=con "dobles" en medio\nB=it\'s',
  'A="cerrada" y algo más\nB=2',
  'sin igual\nA=1',
  '=sin clave\nA=1',
  'A 1\nB=2',
  'A=1\n\n\n   \nB=2\n\n',
  'CLAVE=señal ñandú\nOTRA="Bogotá, D. C."',
  'A=$B\nB=${A}\nC="$A"',
  'A.b-c=1\n1A=2\nA B=3',
  'A=1\\\nB=2',
  'A=1\rB=2\rC=3',
  'A:1\nB: 2\nC=3',
  'ADMIN_ALLOWED_IPS=203.0.113.7, 192.168.1.0/24 # la oficina\nADMIN_SESSION_HOURS= 12',
  'A="sin cerrar',
  'A=\'sin cerrar # nota',
  'A=   ',
  'A=1 # al final',
  'A= # solo nota\nB=2',
  'A=#nota\nB=2',
  '=1',
  'export =1\nB=2',
  '  A=1\n\n   sin igual\n  # nota\n  B=2\n\tC="3"\n  D=4',
  'A=  "con espacio antes"\nB=\n  C=3',
  'A="uno"B="dos"\nC=3',
  'A=``\nB=`x\ny` z\nC=1',
  'sin igual'
];

writeFileSync(SALIDA, TEXTOS.map((texto) => `${JSON.stringify({ texto, pares: Object.entries(parseEnv(texto)).sort(([a], [b]) => (a < b ? -1 : 1)) })}\n`).join(''));
console.log(`${TEXTOS.length} textos → ${SALIDA}`);
