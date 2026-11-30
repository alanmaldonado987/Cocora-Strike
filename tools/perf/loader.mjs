// tools/perf/loader.mjs
// Hook de módulos para Node: resuelve los imports absolutos del cliente ('/shared/...', '/Modelos%203D/...')
// contra la raíz del repo, como lo hace el servidor Express en el navegador.
import { pathToFileURL, fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('/') && !existsSync(specifier)) {
    let p = decodeURIComponent(specifier);
    if (p.startsWith('/assets/') || p.startsWith('/js/')) p = '/client' + p;
    return next(pathToFileURL(path.join(ROOT, p)).href, context);
  }
  return next(specifier, context);
}
