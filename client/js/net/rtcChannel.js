// client/js/net/rtcChannel.js
// Abre y vigila el canal UDP con el servidor de Rust (rust/cocora-server/src/canal.rs): un canal de datos de WebRTC sin orden
// y en el que lo que no sale a tiempo caduca. Es WebRTC porque los demás medios de mandar por UDP piden una página segura, y en la LAN se entra por http://.
// La oferta y la respuesta van por Socket.IO, y solo se ofrece si el servidor dice que lo atiende: el de Node nunca lo dice.
// Mientras no abra, o si se cae, todo sigue por el WebSocket. Qué va por él lo decide net/worldChannel.js.

import { C2S, S2C } from '/shared/protocol.js';
import { CHANNEL_OPTIONS } from './channelPackets.js';

/** Sin abrir en este tiempo, el UDP está cerrado en el camino: no se insiste hasta la próxima conexión. */
export const OPEN_TIMEOUT_MS = 4000;
/** Si ya había servido y se cayó, cuánto se espera para abrir otro. */
export const REOPEN_MS = 5000;

/**
 * @param {{ socket: any, onPacket: (buffer: ArrayBuffer) => void, onOpen?: () => void, onClose?: () => void,
 *   RTC?: typeof RTCPeerConnection }} o RTC: sin él (o en un navegador que no lo tiene) nunca se ofrece
 */
export function createRtcChannel({ socket, onPacket, onOpen, onClose, RTC = globalThis.RTCPeerConnection }) {
  /** @type {RTCPeerConnection | null} */
  let peer = null;
  /** @type {RTCDataChannel | null} */
  let channel = null;
  let isOpen = false;
  /** El servidor de esta conexión lo atiende. */
  let offered = false;
  let timer = 0;

  function drop() {
    clearTimeout(timer);
    const [oldPeer, wasOpen] = [peer, isOpen];
    peer = channel = null; // (antes de cerrar: sus avisos ya no cuentan)
    isOpen = false;
    oldPeer?.close();
    if (!wasOpen) return;
    onClose?.();
    if (offered) timer = setTimeout(offer, REOPEN_MS);
  }

  async function offer() {
    if (!RTC || peer) return;
    const mine = new RTC();
    peer = mine;
    const data = mine.createDataChannel('estado', CHANNEL_OPTIONS);
    channel = data;
    data.binaryType = 'arraybuffer';
    const markOpen = () => {
      if (peer !== mine || isOpen) return;
      clearTimeout(timer);
      isOpen = true;
      onOpen?.();
    };
    data.onopen = markOpen;
    data.onmessage = (e) => {
      markOpen(); // (el primer paquete puede adelantarse al aviso)
      if (peer === mine) onPacket(e.data);
    };
    data.onclose = () => {
      if (peer === mine) drop();
    };
    // Con la página trabada armando el mapa, el plazo puede vencer con el canal ya abierto y su aviso en la cola
    timer = setTimeout(() => (data.readyState === 'open' ? markOpen() : drop()), OPEN_TIMEOUT_MS);
    try {
      await mine.setLocalDescription();
      if (peer === mine) socket.emit(C2S.CHANNEL_OFFER, { sdp: mine.localDescription?.sdp });
    } catch {
      if (peer === mine) drop(); // sin canal se juega igual
    }
  }

  socket.on(S2C.CHANNEL_READY, () => {
    offered = true;
    drop();
    clearTimeout(timer);
    offer();
  });
  socket.on(S2C.CHANNEL_ANSWER, ({ sdp }) => {
    peer?.setRemoteDescription({ type: 'answer', sdp }).catch(drop);
  });
  socket.on('disconnect', () => {
    offered = false;
    drop();
    clearTimeout(timer);
  });

  return {
    get open() {
      return isOpen;
    },
    /** @param {ArrayBuffer} buffer */
    send(buffer) {
      if (isOpen && channel?.readyState === 'open') channel.send(buffer);
    },
    /** Deja este canal; si el servidor sigue ahí, más tarde se abre otro. */
    close: drop
  };
}
