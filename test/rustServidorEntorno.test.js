// test/rustServidorEntorno.test.js
// El archivo .env del servidor de Rust: vale como en Node, el sistema manda sobre él y no sale en la consola. Cómo se lee cada
// línea lo comprueba cargo test (rust/cocora-server/src/entorno.rs). Fase 5a de docs/MIGRACION_RUST.md. Sin el binario
// (cargo build --release -p cocora-server --manifest-path rust/Cargo.toml) se salta.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { freePort, withGameFolder } from './helpers/servidorRust.mjs';

/** Las que lee el servidor: las de quien corre la prueba no cuentan. */
const READ = ['PORT', 'HOST', 'MAX_PLAYERS', 'PUBLIC_URL', 'TRUST_PROXY', 'LOG_CONNECTIONS', 'ADMIN_USER', 'ADMIN_PASSWORD', 'ADMIN_ALLOWED_IPS', 'ADMIN_SESSION_HOURS', 'COCORA_CANAL', 'COCORA_GRABAR'];
const CLEAN = Object.fromEntries(Object.entries(process.env).filter(([k]) => !READ.includes(k.toUpperCase())));

/** Arranca el servidor en `root`, sin decirle el puerto y solo para este equipo, y espera a que diga dónde escucha. */
async function launch(root, env, run) {
  const child = spawn(serverBinary(), ['--raiz', root], { env: { ...CLEAN, HOST: '127.0.0.1', ACCOUNTS: '0', ERROR_LOG_DIR: path.join(tmpdir(), 'cocora-registro-pruebas'), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const gone = new Promise((resolve) => child.once('close', resolve));
  try {
    const url = await new Promise((resolve, reject) => {
      child.once('close', () => reject(new Error(`no arrancó: ${output}`)));
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => {
        output += chunk;
        const said = output.match(/escuchando en (\S+)[^]*administración/)?.[1];
        if (said) resolve(said);
      });
    });
    await run({ url, output: () => output });
  } finally {
    child.kill();
    await gone;
  }
}

describe('.env del servidor de Rust', { skip: serverBinary() ? false : 'falta compilar cocora-server' }, () => {
  test('vale lo del archivo, aunque lo guarde el Bloc de notas; con la variable en el sistema, manda la del sistema', async () => {
    const [ofFile, ofSystem] = [await freePort(), await freePort()];
    await withGameFolder(async (root) => {
      await writeFile(path.join(root, '.env'), `\uFEFF# Puerto del juego\r\nPORT=${ofFile} # el de siempre\r\nPUBLIC_URL="https://juego.ejemplo/#a"\r\n`);
      await launch(root, {}, async ({ url }) => {
        assert.equal(url, `http://127.0.0.1:${ofFile}`);
        assert.equal((await (await fetch(`${url}/health`)).json()).publicUrl, 'https://juego.ejemplo/#a');
      });
      await launch(root, { PORT: String(ofSystem) }, async ({ url }) => assert.equal(url, `http://127.0.0.1:${ofSystem}`));
    });
  });

  test('sin archivo arranca igual', async () => {
    const port = await freePort();
    await withGameFolder((root) => launch(root, { PORT: String(port) }, async ({ url }) => assert.equal(url, `http://127.0.0.1:${port}`)));
  });

  test('con la contraseña del panel en el archivo hay panel, y la consola no la dice', async () => {
    const password = randomBytes(12).toString('hex');
    await withGameFolder(async (root) => {
      await writeFile(path.join(root, '.env'), `PORT=${await freePort()}\nADMIN_PASSWORD='${password}'\n`);
      await launch(root, {}, async ({ url, output }) => {
        const enter = (value) => fetch(`${url}/admin/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ user: 'admin', password: value }) });
        assert.match((await enter(password)).headers.get('set-cookie') ?? '', /^cocora_admin=/);
        assert.equal((await enter(`'${password}'`)).headers.get('set-cookie'), null);
        assert.ok(!output().includes(password), 'la contraseña salió en la consola');
      });
    });
  });
});
