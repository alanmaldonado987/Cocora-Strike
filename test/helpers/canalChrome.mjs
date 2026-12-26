// test/helpers/canalChrome.mjs
// Chrome abierto en una página http que no es local, como la de quien entra por la dirección de la LAN: ahí el navegador
// niega WebTransport y lo demás de las páginas seguras (docs/MIGRACION_RUST.md, «Fase 4»). Lo usa test/rustCanal.test.js.

import { createRequire } from 'node:module';
import { CHANNEL_OPTIONS } from '../../client/js/net/channelPackets.js';

const SOCKET_IO = createRequire(import.meta.url).resolve('../../node_modules/socket.io/client-dist/socket.io.js');
const HOST = 'juego.prueba';

/** Chrome, o null si este equipo no tiene Chrome o Playwright. */
export async function launchChrome() {
  try {
    const { chromium } = await import('@playwright/test');
    return await chromium.launch({ channel: 'chrome', args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`] });
  } catch {
    return null;
  }
}

/**
 * Una página del servidor con el cliente de Socket.IO ya cargado (`io`).
 * @param {import('@playwright/test').Browser} browser
 * @param {string} url la del servidor, en 127.0.0.1
 */
export async function openPage(browser, url) {
  const page = await browser.newPage();
  await page.goto(`${url.replace('127.0.0.1', HOST)}/health`);
  await page.addScriptTag({ path: SOCKET_IO });
  return page;
}

/**
 * Entra por Socket.IO y abre el canal en la página: quedan en `window.prueba` el socket, la conexión y el canal.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{ secure: boolean, webTransport: string, openMs: number | null }>} openMs: null si no abrió en 4 s
 */
export function openChannel(page) {
  return page.evaluate(async (options) => {
    const until = (ms) => new Promise((resolve) => setTimeout(() => resolve(null), ms));
    const began = performance.now();
    const socket = globalThis.io({ transports: ['websocket'] });
    const ready = new Promise((resolve) => socket.once('channel_ready', () => resolve(true)));
    const peer = new globalThis.RTCPeerConnection();
    const channel = peer.createDataChannel('estado', options);
    channel.binaryType = 'arraybuffer';
    globalThis.prueba = { socket, peer, channel };
    const opened = new Promise((resolve) => channel.addEventListener('open', () => resolve(performance.now() - began), { once: true }));
    let openMs = null;
    if (await Promise.race([ready, until(4000)])) {
      socket.once('channel_answer', ({ sdp }) => peer.setRemoteDescription({ type: 'answer', sdp }));
      await peer.setLocalDescription();
      socket.emit('channel_offer', { sdp: peer.localDescription.sdp });
      openMs = await Promise.race([opened, until(4000)]);
    }
    return { secure: globalThis.isSecureContext, webTransport: typeof globalThis.WebTransport, openMs };
  }, CHANNEL_OPTIONS);
}

/**
 * Abre el canal UDP de una conexión de Node, con el WebRTC de Chrome: Node no lo tiene.
 * @param {import('@playwright/test').Page} page una página nueva por canal
 * @param {any} socket su conexión de Socket.IO, por donde van la oferta y la respuesta
 * @param {(buffer: ArrayBuffer) => void} onPacket
 * @param {(sdp: string) => string} [route] cambia la respuesta del servidor, para pasar por otro puerto (redMalaUdp.mjs)
 * @returns {Promise<{ offer: string, send: (buffer: ArrayBuffer) => void, close: () => void }>} cuando ya abrió
 */
export async function pipeChannel(page, socket, onPacket, route = (sdp) => sdp) {
  await page.exposeFunction('fromChannel', (text) => onPacket(new Uint8Array(Buffer.from(text, 'base64')).buffer));
  const sdp = await page.evaluate(async (options) => {
    const peer = new globalThis.RTCPeerConnection();
    const channel = peer.createDataChannel('estado', options);
    channel.binaryType = 'arraybuffer';
    channel.addEventListener('message', (e) => globalThis.fromChannel(btoa(Array.from(new Uint8Array(e.data), (b) => String.fromCharCode(b)).join(''))));
    globalThis.prueba = { peer, channel, opened: new Promise((resolve) => channel.addEventListener('open', resolve, { once: true })) };
    await peer.setLocalDescription();
    return peer.localDescription.sdp;
  }, CHANNEL_OPTIONS);
  const answer = new Promise((resolve, reject) => {
    socket.once('channel_answer', resolve);
    setTimeout(() => reject(new Error('el servidor no contestó la oferta del canal')), 5000).unref();
  });
  socket.emit('channel_offer', { sdp });
  await page.evaluate(async (d) => {
    await globalThis.prueba.peer.setRemoteDescription({ type: 'answer', sdp: d });
    await globalThis.prueba.opened;
  }, route((await answer).sdp));
  return {
    offer: sdp,
    send: (buffer) => {
      page.evaluate((text) => globalThis.prueba.channel.send(Uint8Array.from(atob(text), (c) => c.charCodeAt(0))), Buffer.from(buffer).toString('base64')).catch(() => {}); // (la página se está cerrando)
    },
    close: () => page.evaluate(() => globalThis.prueba.channel.close())
  };
}
