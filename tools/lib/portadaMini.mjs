// Miniaturas de las portadas (~1 KB), incrustadas en client/index.html: se ven al instante mientras baja la portada
// de verdad. Las rehace tools/capture_cargas.mjs. Suelto: node tools/lib/portadaMini.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INICIO = '    /* portada-mini: generado por tools/lib/portadaMini.mjs */';
const FIN = '    /* fin portada-mini */';

export async function incrustarPortadas() {
  const capas = async (file) => {
    const src = path.join(ROOT, 'client', 'assets', 'ui', file);
    const mini = await sharp(src).resize({ width: file.includes('movil') ? 36 : 64 }).webp({ quality: 55 }).toBuffer();
    return `#loading-screen { background-image: url('/assets/ui/${file}'), url('data:image/webp;base64,${mini.toString('base64')}'); }`;
  };
  const bloque = [
    INICIO,
    `    ${await capas('splash.jpg')}`,
    `    @media (max-aspect-ratio: 3/2) { ${await capas('splash_43.jpg')} }`,
    `    @media (max-aspect-ratio: 4/5) { ${await capas('splash_movil.jpg')} }`,
    FIN
  ];
  const file = path.join(ROOT, 'client', 'index.html');
  const html = fs.readFileSync(file, 'utf8');
  const eol = html.includes('\r\n') ? '\r\n' : '\n';
  const a = html.indexOf(INICIO);
  const b = html.indexOf(FIN);
  if (a < 0 || b < 0) throw new Error('client/index.html no tiene las marcas portada-mini');
  fs.writeFileSync(file, html.slice(0, a) + bloque.join(eol) + html.slice(b + FIN.length));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await incrustarPortadas();
