// Al arrancar con el puerto ocupado por otro servidor del juego, solo quien arranca desde una terminal se lo quita.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pidFromNetstat, shouldTakePort } from '../tools/lib/portTakeover.mjs';

const NETSTAT = [
  '  Proto  Dirección local        Dirección remota       Estado           PID',
  '  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1432',
  '  TCP    0.0.0.0:30000          0.0.0.0:0              LISTENING       77',
  '  TCP    127.0.0.1:52606        127.0.0.1:3000         TIME_WAIT       0',
  '  TCP    127.0.0.1:3000         127.0.0.1:52700        ESTABLISHED     29588',
  '  TCP    0.0.0.0:3000           0.0.0.0:0              LISTENING       29588',
  '  TCP    [::]:3100              [::]:0                 LISTENING       16556'
].join('\r\n');

test('encuentra el proceso que escucha en el puerto, sin confundirlo con otros', () => {
  assert.equal(pidFromNetstat(NETSTAT, 3000), 29588);
  assert.equal(pidFromNetstat(NETSTAT, 3100), 16556);
  assert.equal(pidFromNetstat(NETSTAT, 300), null);
  assert.equal(pidFromNetstat(NETSTAT, 52606), null);
  assert.equal(pidFromNetstat('', 3000), null);
});

test('solo toma el puerto quien arranca desde una terminal, salvo que TOMAR_PUERTO lo fuerce', () => {
  assert.equal(shouldTakePort({}, true), true);
  assert.equal(shouldTakePort({}, false), false);
  assert.equal(shouldTakePort({ TOMAR_PUERTO: '1' }, false), true);
  assert.equal(shouldTakePort({ TOMAR_PUERTO: '0' }, true), false);
});
