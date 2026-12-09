// client/js/player/emotes.js
// Gestos (bailes) del jugador local: menú circular (tecla N), empezar y cortar el gesto y vista mientras dura.
// Mientras se baila la cámara pasa a tercera persona y gira alrededor del jugador sin girarlo (como en los battle
// royale): el cuerpo se queda mirando hacia donde miraba al empezar, también para los demás (netYaw).
// Moverse, saltar, disparar, agacharse o dejar el suelo cortan el gesto (el servidor también lo corta).

import { PLAYER_STATE } from '/shared/mapData.js';
import { EMOTES, getEmote } from '/shared/emotes.js';

/** Teclas de movimiento que cortan el gesto. */
const MOVE_KEYS = Object.freeze(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyC', 'KeyX', 'ControlLeft']);
/** Recorrido del ratón (px) para elegir un sector del menú. */
const WHEEL_PICK_PX = 40;

export const emoteMethods = {
  /** Si ahora mismo se puede empezar un gesto. */
  canEmote() {
    return Boolean(
      this.active &&
        this.alive &&
        this.state === PLAYER_STATE.GROUND &&
        !this.isSwimming &&
        !this.isSliding &&
        !this.isCrouching &&
        !this.isHealing &&
        !this.reloading
    );
  },

  /** Abre o cierra el menú de gestos (lo dibuja ui/emoteWheel.js a través de onEmoteMenuChange). */
  toggleEmoteMenu(open = !this.emoteMenuOpen) {
    open = Boolean(open) && this.canEmote();
    if (open === Boolean(this.emoteMenuOpen)) return;
    this.emoteMenuOpen = open;
    this.emoteWheelX = 0;
    this.emoteWheelY = 0;
    this.emoteWheelPick = -1;
    this.onEmoteMenuChange?.(open, -1);
  },

  /** Ratón con el menú abierto: la dirección del recorrido elige el sector (como una rueda). */
  emoteWheelMove(dx, dy) {
    const x = Math.max(-120, Math.min(120, (this.emoteWheelX || 0) + dx));
    const y = Math.max(-120, Math.min(120, (this.emoteWheelY || 0) + dy));
    this.emoteWheelX = x;
    this.emoteWheelY = y;
    let pick = -1;
    if (Math.hypot(x, y) >= WHEEL_PICK_PX) {
      // Sector 0 arriba, en el sentido de las agujas del reloj
      const ang = (Math.atan2(x, -y) + Math.PI * 2) % (Math.PI * 2);
      pick = Math.round(ang / ((Math.PI * 2) / EMOTES.length)) % EMOTES.length;
    }
    if (pick !== this.emoteWheelPick) {
      this.emoteWheelPick = pick;
      this.onEmoteMenuChange?.(true, pick);
    }
  },

  /**
   * Tecla con el menú abierto: 1..n eligen, N o Escape lo cierran. Devuelve true si la tecla era del menú.
   * @param {string} code
   */
  emoteMenuKey(code) {
    const m = /^Digit([1-9])$/.exec(code);
    if (m) {
      const def = EMOTES[Number(m[1]) - 1];
      this.toggleEmoteMenu(false);
      if (def) this.startEmote(def.id);
      return true;
    }
    if (code === 'KeyN' || code === 'Escape') {
      this.toggleEmoteMenu(false);
      return true;
    }
    return false;
  },

  /** Clic con el menú abierto: el sector señalado (o nada si el ratón está en el centro). */
  emoteMenuClick() {
    const def = EMOTES[this.emoteWheelPick];
    this.toggleEmoteMenu(false);
    if (def) this.startEmote(def.id);
  },

  /** Empieza un gesto (y lo avisa al servidor). */
  startEmote(id) {
    const def = getEmote(id);
    if (!def || !this.canEmote()) return false;
    this.emoteSeq = ((this.emoteSeq || 0) + 1) % 1000;
    this.emoteId = def.id;
    this.emoteValue = `${def.id}#L${this.emoteSeq}`;
    this.emoteEndsAt = def.loop ? Infinity : performance.now() + def.seconds * 1000;
    this.emoteYaw = this.yaw;
    this.onEmoteRequest?.(def.id);
    return true;
  },

  /** Corta el gesto; notify=false cuando ya terminó solo (el servidor lo termina por su cuenta). */
  stopEmote(notify = true) {
    if (!this.emoteId) return;
    this.emoteId = null;
    this.emoteValue = '';
    if (notify) this.onEmoteRequest?.(null);
  },

  /** Cada fotograma: fin del gesto o corte por moverse, disparar o dejar de poder hacerlo. */
  updateEmote() {
    if (this.emoteMenuOpen && !this.canEmote()) this.toggleEmoteMenu(false);
    if (!this.emoteId) return;
    if (performance.now() >= this.emoteEndsAt) {
      this.stopEmote(false);
      return;
    }
    const moving = MOVE_KEYS.some((k) => this.keys[k]);
    if (moving || this.mouseDownLeft || this.pendingShotPress || this.aimingZoom || !this.canEmote()) this.stopEmote(true);
  },

  /** Giro del cuerpo que se envía al servidor: bailando, el del principio del gesto (la cámara orbita sola). */
  get netYaw() {
    return this.emoteId && Number.isFinite(this.emoteYaw) ? this.emoteYaw : this.yaw;
  }
};
