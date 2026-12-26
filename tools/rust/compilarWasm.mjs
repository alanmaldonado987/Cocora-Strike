// tools/rust/compilarWasm.mjs
// Compila rust/cocora-wasm a WASM y genera su módulo de JavaScript en shared/wasm/ (no va a git).
//
//   npm run wasm
//
// Necesita Rust con el objetivo wasm32-unknown-unknown y wasm-bindgen-cli en la misma versión que la crate
// wasm-bindgen de rust/Cargo.lock (si falta, se imprime el comando exacto para instalarlo).

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const RUST = path.join(ROOT, 'rust');
const OUT = path.join(ROOT, 'shared', 'wasm');

/** Versión de la crate wasm-bindgen fijada en Cargo.lock. */
function versionBindgen() {
  const lock = readFileSync(path.join(RUST, 'Cargo.lock'), 'utf8');
  const m = /name = "wasm-bindgen"\r?\nversion = "([^"]+)"/.exec(lock);
  if (!m) throw new Error('rust/Cargo.lock no tiene wasm-bindgen: compila primero rust/cocora-wasm');
  return m[1];
}

/** @param {string} cmd @param {string[]} args */
function run(cmd, args) {
  execFileSync(cmd, args, { cwd: RUST, stdio: 'inherit' });
}

const version = versionBindgen();
let instalada = '';
try {
  instalada = execFileSync('wasm-bindgen', ['--version'], { encoding: 'utf8' }).trim().split(/\s+/)[1] ?? '';
} catch {
  // sin wasm-bindgen en el PATH
}
if (instalada !== version) {
  console.error(
    `Se necesita wasm-bindgen-cli ${version}${instalada ? ` (hay ${instalada})` : ''}:\n` +
      `  cargo install wasm-bindgen-cli --version ${version} --locked`
  );
  process.exit(1);
}

run('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '-p', 'cocora-wasm']);
const wasm = path.join(RUST, 'target', 'wasm32-unknown-unknown', 'release', 'cocora_wasm.wasm');
// --target web: un módulo ES que sirve igual en el navegador y en Node (la inicialización recibe los bytes)
run('wasm-bindgen', ['--target', 'web', '--out-dir', OUT, '--no-typescript', wasm]);
console.log(`WASM listo en ${path.relative(ROOT, OUT)}`);
