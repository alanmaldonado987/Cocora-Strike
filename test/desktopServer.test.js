// Servidor de escritorio: configuración del panel (desktop/common/serverSettings.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_SERVER_SETTINGS,
  sanitizeServerSettings,
  validateServerSettings,
  loadServerSettings,
  saveServerSettings,
  serverEnv,
  shareAddresses,
  lanAddressesFrom
} from '../desktop/common/serverSettings.js';

test('servidor: valores inválidos vuelven a los de fábrica', () => {
  assert.deepEqual(sanitizeServerSettings(null), { ...DEFAULT_SERVER_SETTINGS });
  const s = sanitizeServerSettings({ port: 80, access: 'todo', publicAddress: 5, trustProxy: 'si', logToFile: false });
  assert.equal(s.port, 3000, 'puertos < 1024 no');
  assert.equal(s.access, 'all');
  assert.equal(s.publicAddress, '');
  assert.equal(s.trustProxy, false);
  assert.equal(s.logToFile, false);
});

test('servidor: validación de lo escrito en el panel', () => {
  assert.deepEqual(validateServerSettings({ port: 3000, publicAddress: '' }), {});
  assert.deepEqual(validateServerSettings({ port: 3000, publicAddress: 'https://cocora.ejemplo.com' }), {});
  assert.deepEqual(validateServerSettings({ port: 3000, publicAddress: 'mi-pc.ddns.net' }), {});
  assert.ok(validateServerSettings({ port: 99999 }).port);
  assert.ok(validateServerSettings({ port: 3000, publicAddress: 'no vale <script>' }).publicAddress);
});

test('servidor: guardar y leer el archivo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cocora-servidor-'));
  const file = path.join(dir, 'server-settings.json');
  assert.equal(loadServerSettings(file).port, 3000);
  saveServerSettings(file, { port: 4000, access: 'local', trustProxy: true });
  const s = loadServerSettings(file);
  assert.equal(s.port, 4000);
  assert.equal(s.access, 'local');
  assert.equal(s.trustProxy, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('servidor: variables de entorno para server/index.js', () => {
  const data = path.join('datos', 'del programa');
  const folders = { ERROR_LOG_DIR: path.join(data, 'logs'), COCORA_GRABAR_DIR: path.join(data, 'recordings') };
  assert.deepEqual(serverEnv(sanitizeServerSettings({}), data), {
    PORT: '3000',
    HOST: '0.0.0.0',
    PUBLIC_URL: '',
    TRUST_PROXY: '0',
    LOG_CONNECTIONS: '1',
    ...folders
  });
  const env = serverEnv(sanitizeServerSettings({ port: 4000, access: 'local', publicAddress: 'x.ddns.net', trustProxy: true, logConnections: false }), data);
  assert.deepEqual(env, { PORT: '4000', HOST: '127.0.0.1', PUBLIC_URL: 'x.ddns.net', TRUST_PROXY: '1', LOG_CONNECTIONS: '0', ...folders });
});

test('servidor: el instalador lleva el ejecutable de Rust y todo lo que ese sirve', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const config = JSON.parse(fs.readFileSync(path.join(root, 'electron-builder.servidor.json'), 'utf8'));
  const table = fs.readFileSync(path.join(root, 'rust', 'cocora-server', 'src', 'archivos.rs'), 'utf8').split('#[cfg(test)]')[0];
  const served = [...table.matchAll(/"(node_modules\/[^"]+)"/g)].map((m) => m[1].replace(/\/[^/]+\.js$/, ''));
  const packed = config.extraResources.filter((r) => r.from.startsWith('node_modules/'));
  assert.deepEqual(packed.map((r) => r.from).sort(), served.sort(), 'una librería que sirve archivos.rs va en extraResources');
  for (const { from, to } of packed) {
    assert.equal(to, `app/${from}`);
    assert.ok(fs.existsSync(path.join(root, from)), from);
  }
  for (const folder of ['client', 'shared']) assert.ok(config.files.includes(`${folder}/**/*`), folder);
  assert.ok(config.extraResources.some((r) => r.from === 'rust/target/release/cocora-server.exe' && r.to === 'app/cocora-server.exe'));
  // electron-builder no falla si falta un archivo de la lista: armaría el instalador sin servidor
  const { scripts } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const name of ['dist:servidor', 'dist:portable:servidor']) assert.match(scripts[name], /^npm run compilar:servidor && /, name);
});

test('servidor: direcciones para compartir según el acceso', () => {
  const lan = [{ address: '192.168.1.20', interface: 'Wi-Fi' }];
  const local = shareAddresses(sanitizeServerSettings({ access: 'local' }), lan, '203.0.113.7');
  assert.deepEqual(local.map((a) => a.address), ['localhost'], 'solo este equipo: nada más');

  const all = shareAddresses(sanitizeServerSettings({}), lan, '203.0.113.7');
  assert.deepEqual(all.map((a) => [a.address, a.port]), [['localhost', '3000'], ['192.168.1.20', '3000'], ['203.0.113.7', '3000']]);

  const proxied = shareAddresses(sanitizeServerSettings({ publicAddress: 'https://cocora.ejemplo.com', trustProxy: true }), lan, '203.0.113.7');
  const last = proxied.at(-1);
  assert.equal(last.address, 'https://cocora.ejemplo.com');
  assert.equal(last.port, '', 'una URL ya trae su puerto');
});

test('servidor: las IP de adaptadores virtuales van al final y marcadas', () => {
  const list = lanAddressesFrom({
    'Ethernet 2': [{ family: 'IPv4', internal: false, address: '192.168.56.1', mac: '0a:00:27:00:00:10' }],
    'Wi-Fi': [
      { family: 'IPv6', internal: false, address: 'fe80::1', mac: 'aa:bb:cc:dd:ee:ff' },
      { family: 'IPv4', internal: false, address: '192.168.40.2', mac: 'aa:bb:cc:dd:ee:ff' }
    ],
    'vEthernet (Default Switch)': [{ family: 'IPv4', internal: false, address: '172.28.32.1', mac: '00:15:5d:01:02:03' }],
    'Loopback Pseudo-Interface 1': [{ family: 'IPv4', internal: true, address: '127.0.0.1' }]
  });
  assert.deepEqual(list.map((a) => [a.address, a.virtual]), [
    ['192.168.40.2', false],
    ['192.168.56.1', true],
    ['172.28.32.1', true]
  ]);
  assert.equal(list[1].interface, 'Ethernet 2 · virtual');
});
