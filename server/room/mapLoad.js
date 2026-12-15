// server/room/mapLoad.js
// Espera de carga del mapa al empezar una partida. El cliente ya no arma el mapa en la sala: lo arma al pulsar JUGAR
// (el anfitrión, antes de pedir la partida) o al recibir GAME_STARTED (los demás), con su pantalla de carga. Al recibir
// GAME_STARTED avisa C2S.MAP_LOADING y, cuando ya puede dibujar la partida, C2S.MAP_READY. Mientras alguien carga, el
// mundo queda quieto (el avión no avanza, la zona no se cierra, los bots no se mueven y nadie salta): nadie aparece a
// mitad de vuelo ni cae sin ver el suelo. Solo se espera a quien avisa que carga (un cliente que no lo hace, o las
// pruebas, no detienen nada), y como mucho MAP_LOAD_WAIT_MS.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

/** Tope de la espera: quien tarde más (o se quede colgado) no retiene a los demás. */
export const MAP_LOAD_WAIT_MS = 60_000;

export const mapLoadMethods = {
  /** Al empezar la partida: abre la ventana en la que los jugadores pueden avisar que cargan el mapa. */
  beginMapLoadWait(now = Date.now()) {
    this.mapLoadWait = { waiting: new Set(), until: now + MAP_LOAD_WAIT_MS };
  },

  /** Este jugador arma el mapa de la partida (solo cuenta quien la juega desde el principio). */
  handleMapLoading(socketId, now = Date.now()) {
    const w = this.mapLoadWait;
    const p = this.players.get(socketId);
    if (!w || now > w.until || !p || p.isBot || p.spectating) return;
    w.waiting.add(socketId);
  },

  /** Este jugador ya tiene el mapa armado y en la GPU. */
  handleMapReady(socketId) {
    this.mapLoadWait?.waiting.delete(socketId);
  },

  /** ¿Sigue la partida quieta esperando a que alguien termine de cargar? (quien se fue ya no cuenta) */
  mapLoadHolding(now = Date.now()) {
    const w = this.mapLoadWait;
    if (!w) return false;
    if (now > w.until) {
      this.mapLoadWait = null;
      return false;
    }
    for (const id of w.waiting) if (!this.players.has(id)) w.waiting.delete(id);
    return w.waiting.size > 0;
  }
};
