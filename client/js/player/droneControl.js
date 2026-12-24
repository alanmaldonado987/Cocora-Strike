// client/js/player/droneControl.js
// Control remoto de los drones (shared/drones.js): J (Atlas X1) y K (Halcón MQ-X) despliegan el dron guardado o, con
// él en el aire, entran y salen de su cámara. Mientras se controla un dron el personaje queda quieto (las teclas y el
// ratón van al dron), la cámara se pone en el dron y un panel muestra su vida y sus armas.
// - Atlas: W/A/S/D avanza y se desliza, Espacio sube, C (o Ctrl) baja, el ratón gira. Marca en el minimapa a los
//   enemigos que ve. Chocarlo rápido contra una casa o un personaje lo hace explotar.
// - Halcón: da vueltas solo. La mira es un punto fijo en el suelo que la torreta sigue sola mientras el dron orbita:
//   el ratón corre ese punto por el suelo (no la cámara), el clic derecho lo fija o lo suelta (el punto fijado se queda
//   quieto aunque se mueva la mira), 1/2/3 elige misil / GBU-12 / BT-500, la rueda hace zoom y Shift muestra la vista
//   cenital (desde arriba de la mira, norte arriba). El clic izquierdo dispara uno a la mira; con un punto fijado lanza
//   la ráfaga (F hace lo mismo): tres impactos en línea recta desde el punto fijado hacia donde está la mira, o los que
//   queden del arma (las marcas en el suelo enseñan dónde caerán). Con 4 (torreta .50) se dispara mientras se tiene el
//   clic izquierdo, a la mira o al punto fijado.
// En primera persona la vista pasa al dron tras el gesto de las manos (fpInteract.js): lanzar el Atlas recién
// desplegado (impulso hacia arriba y el mando a las manos) o coger el mando (Halcón, o volver a un dron en el aire);
// al volver al personaje, el mando baja y el arma sube.

import * as THREE from 'three';
import { DRONE_TYPES, HALCON_WEAPONS, HALCON_WEAPON_IDS } from '/shared/drones.js';
import { getSettings } from '../core/settings.js';

const SEND_INTERVAL = 0.05;
const SPOT_INTERVAL = 0.25;
const SPOT_MS = 5000;
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
/** Halcón: la cámara de la torreta va esto por debajo del centro del modelo (igual que el servidor). */
const HALCON_CAMERA_DROP = 1.6;
/** Halcón: zoom con el que se entra y distancia inicial de la mira delante del personaje (m). */
const HALCON_ZOOM_START = 2;
const HALCON_AIM_START_M = 25;
/** Ráfaga (F): impactos en línea desde el punto fijado, a esto (m) uno del otro (igual que el servidor, HALCON_SALVO). */
const SALVO_COUNT = 3;
const SALVO_GAP_M = 10;
/** La dirección de la ráfaga la da la mira; a menos de esto (m) del punto fijado se usa la del dron al punto. */
const SALVO_MIN_DIR_M = 2;

export class DroneControl {
  /**
   * @param {{ net: any, camera: THREE.PerspectiveCamera, localPlayer: any, world: any, hud: any, audio?: any }} deps
   */
  constructor({ net, camera, localPlayer, world, hud, audio }) {
    this.net = net;
    this.camera = camera;
    this.localPlayer = localPlayer;
    this.world = world;
    this.hud = hud;
    this.audio = audio;
    this.items = { atlas: 0, halcon: 0 };
    this.active = {};
    this.controlId = null;
    this.controlType = null;
    this.keys = {};
    this.yaw = 0;
    this.pitch = -0.2;
    this.weapon = 'missile';
    this.zoom = 1;
    /** Halcón: la mira en el suelo (m, mundo) y si está fijada (el punto fijado lo manda el servidor en state.lock). */
    this.aim = { x: 0, z: 0 };
    this.locked = false;
    /** Halcón: clic izquierdo apretado con la torreta .50 elegida (el servidor pone la cadencia). */
    this.trigger = false;
    /** @type {THREE.Mesh | null} anillo en el suelo sobre el punto fijado */
    this.lockMarker = null;
    /** @type {THREE.Object3D | null} el Halcón propio, escondido mientras se mira desde su torreta */
    this.hiddenDrone = null;
    this.sendAccum = 0;
    this.spotAccum = 0;
    /** Lo que falta (s) para que la vista pase al dron: el gesto de las manos en primera persona. */
    this.handoff = 0;
    /** Enemigos vistos por el Atlas: id -> { x, z, until } (los dibuja el minimapa). */
    this.spotted = new Map();
    this.ui = this.createUi();
  }

  isControlling() {
    return Boolean(this.controlId);
  }

  /** ¿La vista ya está en el dron? (mientras dura el gesto de las manos, aún en el personaje) */
  viewOnDrone() {
    return Boolean(this.controlId) && Boolean(this.viewing);
  }

  // ------------------------------------------------------------------ estado que manda el servidor

  onItems(data) {
    const before = this.items;
    this.items = { atlas: 0, halcon: 0, ...(data.items || {}) };
    this.active = data.active || {};
    const prev = this.controlId;
    this.controlId = data.control || null;
    this.controlType = null;
    if (this.controlId) {
      for (const [type, id] of Object.entries(this.active)) if (id === this.controlId) this.controlType = type;
    }
    // Recién desplegado: el que estaba guardado ya no está; de un dron a otro, sin pasar por el personaje
    if (this.controlId && this.controlId !== prev) {
      this.enterControl(Boolean(this.controlType && before[this.controlType] > 0 && !(this.items[this.controlType] > 0)), Boolean(prev));
    }
    if (!this.controlId && prev) this.exitControl();
    if (data.message) this.hud.showToast(data.message);
    this.refreshChips();
  }

  onDestroyed(data) {
    if (data.droneId === this.controlId) {
      this.controlId = null;
      this.exitControl();
    }
    if (this.active[data.type] === data.droneId) delete this.active[data.type];
    this.refreshChips();
  }

  reset() {
    this.items = { atlas: 0, halcon: 0 };
    this.active = {};
    if (this.controlId) this.exitControl();
    this.controlId = null;
    this.spotted.clear();
    this.refreshChips();
  }

  /**
   * @param {boolean} [fresh] el dron se acaba de desplegar (el Atlas se lanza con las manos)
   * @param {boolean} [fromDrone] se venía de manejar otro dron: la vista ya está en un dron (sin gesto ni espera)
   */
  enterControl(fresh = false, fromDrone = false) {
    this.localPlayer.clearActiveInputs?.();
    this.showOwnDrone();
    // Primera persona: antes de pasar la vista al dron, las manos lo lanzan o cogen el mando (0 si no se ve). El gesto se
    // queda con el mando en las manos hasta que la vista pasa de verdad (setInteractHold)
    this.handoff = 0;
    try {
      if (!fromDrone) this.handoff = this.localPlayer.playInteractGesture?.(fresh && this.controlType === 'atlas' ? 'drone_launch' : 'drone_link') || 0;
      this.localPlayer.fpRig?.setInteractHold?.(this.handoff > 0);
    } catch (err) {
      // El gesto nunca deja el control a medias: sin él, la vista pasa en el acto
      console.warn('[dron] gesto de las manos', err?.message || err);
      this.handoff = 0;
    }
    this.viewing = !(this.handoff > 0);
    const v = this.world.getDroneView(this.controlId);
    this.yaw = v ? v.yaw : this.localPlayer.yaw;
    this.pitch = this.controlType === 'halcon' ? -0.9 : -0.15;
    this.zoom = this.controlType === 'halcon' ? HALCON_ZOOM_START : 1;
    // Halcón: la mira empieza delante del personaje, sin fijar
    const py = Number(this.localPlayer.yaw) || 0;
    this.aim = {
      x: (Number(this.localPlayer.x) || 0) + Math.sin(py) * HALCON_AIM_START_M,
      z: (Number(this.localPlayer.z) || 0) + Math.cos(py) * HALCON_AIM_START_M
    };
    this.locked = false;
    this.trigger = false;
    this.keys = {};
    this.ui.root.classList.toggle('hidden', this.handoff > 0);
    this.ui.root.dataset.type = this.controlType || '';
    this.audio?.playSelect?.();
  }

  exitControl() {
    // De vuelta al personaje: el mando baja y el arma sube (primera persona)
    try {
      this.localPlayer.fpRig?.setInteractHold?.(false);
      this.localPlayer.playInteractGesture?.('drone_return');
    } catch (err) {
      console.warn('[dron] gesto de las manos', err?.message || err);
    }
    this.handoff = 0;
    this.viewing = false;
    this.showOwnDrone();
    this.keys = {};
    this.controlType = null;
    this.locked = false;
    this.trigger = false;
    if (this.lockMarker) this.lockMarker.visible = false;
    if (this.salvoMarkers) for (const m of this.salvoMarkers) m.visible = false;
    this.ui.root.classList.add('hidden');
    this.ui.root.classList.remove('locked');
    this.camera.fov = this.savedFov ?? this.camera.fov;
    this.camera.updateProjectionMatrix();
    this.savedFov = undefined;
  }

  // ------------------------------------------------------------------ entrada (input.js la manda aquí primero)

  /** @returns {boolean} true si la tecla fue para los drones */
  onKeyDown(code, e) {
    if (code === 'KeyJ' || code === 'KeyK') {
      if (!e.repeat) this.net.droneUse(code === 'KeyJ' ? 'atlas' : 'halcon');
      return true;
    }
    if (!this.controlId || code === 'Escape') return false;
    // Con la vista aún en el personaje (gesto de las manos) las teclas no mueven el dron a ciegas
    if (!this.viewing) return true;
    this.keys[code] = true;
    if (this.controlType === 'halcon' && !e.repeat) {
      const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(code);
      if (idx >= 0) {
        this.releaseTrigger();
        this.weapon = HALCON_WEAPON_IDS[idx];
        this.audio?.playSelect?.();
      }
      if (code === 'KeyF') this.fireSalvo();
    }
    return true;
  }

  onKeyUp(code) {
    if (!this.controlId) return false;
    this.keys[code] = false;
    return true;
  }

  /** Ratón (px) o arrastre táctil (con su propia sensibilidad en rad/px, core/touchControls.js). */
  onMouseMove(dx, dy, radPerPx) {
    if (!this.controlId) return false;
    const prefs = getSettings();
    if (!this.viewing) return true; // (ni gira la cámara del dron sin verla)
    const sens = radPerPx ?? 0.0022 * prefs.sensitivity;
    if (this.controlType === 'halcon') {
      // La mira corre por el suelo en el marco de la pantalla: arriba = lejos del dron, derecha = derecha. Un píxel vale
      // lo mismo que giraría la cámara (sens radianes) a la distancia de la mira, partido por el zoom
      const v = this.world.getDroneView(this.controlId);
      const pos = v ? v.root.position : this.camera.position;
      const dist = Math.max(15, Math.hypot(this.aim.x - pos.x, this.aim.z - pos.z));
      const mPerPx = (sens * dist) / Math.max(1, this.zoom);
      const fwd = -dy * mPerPx * (prefs.invertY ? -1 : 1);
      const side = dx * mPerPx;
      const yaw = this.aimFrameYaw(pos);
      // Adelante = (sin yaw, cos yaw); derecha = (-cos yaw, sin yaw) (misma convención que el jugador)
      this.aim.x += Math.sin(yaw) * fwd - Math.cos(yaw) * side;
      this.aim.z += Math.cos(yaw) * fwd + Math.sin(yaw) * side;
      const range = DRONE_TYPES.halcon.laserRange;
      const ax = this.aim.x - pos.x;
      const az = this.aim.z - pos.z;
      const d = Math.hypot(ax, az);
      if (d > range) {
        this.aim.x = pos.x + (ax / d) * range;
        this.aim.z = pos.z + (az / d) * range;
      }
      return true;
    }
    this.yaw -= dx * sens;
    this.pitch -= dy * sens * (prefs.invertY ? -1 : 1);
    this.pitch = Math.max(-1.4, Math.min(0.6, this.pitch));
    return true;
  }

  /** Halcón: rumbo del marco de la mira: norte en la vista cenital; si no, del dron hacia la mira. */
  aimFrameYaw(pos) {
    if (this.topView()) return 0;
    return Math.atan2(this.aim.x - pos.x, this.aim.z - pos.z);
  }

  /** Halcón: vista cenital mientras se tiene Shift. */
  topView() {
    return this.controlType === 'halcon' && Boolean(this.keys.ShiftLeft || this.keys.ShiftRight);
  }

  onMouseDown(button) {
    if (!this.controlId) return false;
    // Durante el gesto el clic no dispara (el Halcón tiraría hacia donde mira el personaje)
    if (!this.viewing) return true;
    if (this.controlType === 'halcon') {
      if (button === 0) {
        if (this.weapon === 'gun') this.pullTrigger();
        else this.fire();
      } else if (button === 2) this.toggleLock();
    }
    return true;
  }

  onMouseUp(button) {
    if (button === 0) this.releaseTrigger();
  }

  /** Torreta: dispara mientras se tenga el clic (el disparador viaja en el mando). */
  pullTrigger() {
    const v = this.world.getDroneView(this.controlId);
    if (!(v?.state?.ammo?.gun > 0)) {
      this.hud.showToast('Sin balas en la torreta · 1/2/3 para cambiar de arma');
      return;
    }
    this.trigger = true;
    this.sendHalconInput();
  }

  releaseTrigger() {
    if (!this.trigger) return;
    this.trigger = false;
    if (this.controlId) this.sendHalconInput();
  }

  /** Halcón: fija el punto del láser (se queda quieto aunque se mueva la mira) o lo suelta. */
  toggleLock() {
    this.locked = !this.locked;
    this.sendHalconInput();
    this.audio?.playSelect?.();
  }

  sendHalconInput() {
    this.net.droneInput({ ax: this.aim.x, az: this.aim.z, lock: this.locked, trigger: this.trigger });
  }

  onWheel(deltaY) {
    if (!this.controlId) return false;
    if (!this.viewing) return true;
    if (this.controlType === 'halcon') this.zoom = Math.max(1, Math.min(5, this.zoom * (deltaY > 0 ? 0.8 : 1.25)));
    return true;
  }

  /** Clic izquierdo: con un punto fijado, la ráfaga (las marcas del suelo); sin él, un solo disparo a la mira. */
  fire() {
    if (!this.viewing) return;
    if (this.locked) {
      this.fireSalvo();
      return;
    }
    const v = this.world.getDroneView(this.controlId);
    if (!v?.state?.ammo || !(v.state.ammo[this.weapon] > 0)) {
      this.hud.showToast(`Sin ${HALCON_WEAPONS[this.weapon].label.toLowerCase()} · 1/2/3 para cambiar de arma`);
      return;
    }
    // El blanco ya lo tiene el servidor: la mira (se manda al día por si acaba de moverse)
    this.sendHalconInput();
    this.net.droneFire(this.weapon);
  }

  /** Punto fijado que mandó el servidor ([x, y, z]) o null. */
  lockPoint() {
    const v = this.world.getDroneView(this.controlId);
    const lock = v?.state?.lock;
    return this.locked && Array.isArray(lock) ? lock : null;
  }

  /** Dirección (unitaria, en el suelo) de la ráfaga: del punto fijado hacia la mira; si están pegados, del dron al punto. */
  salvoDir(lock) {
    let dx = this.aim.x - lock[0];
    let dz = this.aim.z - lock[2];
    let len = Math.hypot(dx, dz);
    if (len < SALVO_MIN_DIR_M) {
      const v = this.world.getDroneView(this.controlId);
      const pos = v ? v.root.position : this.camera.position;
      dx = lock[0] - pos.x;
      dz = lock[2] - pos.z;
      len = Math.hypot(dx, dz) || 1;
    }
    return { x: dx / len, z: dz / len };
  }

  /** Ráfaga (clic o F con un punto fijado): hasta tres impactos en línea desde el punto fijado hacia la mira. */
  fireSalvo() {
    if (!this.viewing) return;
    if (this.weapon === 'gun') {
      this.hud.showToast('La torreta no hace ráfaga en línea: mantén el clic');
      return;
    }
    if (!this.locked) {
      this.hud.showToast('Ráfaga: fija primero un punto con el clic derecho y apunta la mira hacia donde seguirá la línea');
      return;
    }
    const v = this.world.getDroneView(this.controlId);
    if (!v?.state?.ammo || !(v.state.ammo[this.weapon] > 0)) {
      this.hud.showToast(`Sin ${HALCON_WEAPONS[this.weapon].label.toLowerCase()} · 1/2/3 para cambiar de arma`);
      return;
    }
    // Recién fijado, el punto del servidor aún no ha llegado: la dirección la pone él (del dron al punto)
    const lock = this.lockPoint();
    const dir = lock ? this.salvoDir(lock) : { x: 0, z: 0 };
    this.sendHalconInput();
    this.net.droneFire(this.weapon, { salvo: true, dx: dir.x, dz: dir.z });
  }

  // ------------------------------------------------------------------ cada fotograma

  update(dt) {
    this.updateSpotting(dt);
    if (!this.controlId) return;
    // El gesto cuenta aunque el dron aún no se vea; la vista pasa cuando acaba y el dron ya está (hasta entonces las manos
    // siguen con el mando: setInteractHold)
    if (this.handoff > 0) this.handoff -= dt;
    const v = this.world.getDroneView(this.controlId);
    if (!v) return;
    if (this.handoff > 0) return; // (sin mando al dron: no se maneja a ciegas)
    if (!this.viewing) {
      this.viewing = true;
      this.ui.root.classList.remove('hidden');
      // Ya en el dron: el gesto se acaba sin volver solo ni sonar mientras se vuela (drone_return al salir)
      try {
        this.localPlayer.fpRig?.parkInteract?.();
      } catch (err) {
        console.warn('[dron] gesto de las manos', err?.message || err);
      }
    }
    // Mando al servidor (20 por segundo)
    this.sendAccum += dt;
    if (this.sendAccum >= SEND_INTERVAL) {
      this.sendAccum = 0;
      const k = this.keys;
      if (this.controlType === 'halcon') this.sendHalconInput();
      else {
        this.net.droneInput({
          mx: (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0),
          mz: (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0),
          up: (k.Space ? 1 : 0) - (k.KeyC || k.ControlLeft || k.ControlRight ? 1 : 0),
          yaw: this.yaw,
          pitch: this.pitch
        });
      }
    }
    // Cámara en el dron
    if (this.savedFov === undefined) this.savedFov = this.camera.fov;
    const pos = v.root.position;
    if (this.controlType === 'atlas') {
      // Cámara del soporte, delante y debajo del cuerpo
      this.camera.position.set(pos.x + Math.sin(this.yaw) * 0.45, pos.y - 0.25, pos.z + Math.cos(this.yaw) * 0.45);
      this.camera.fov = 78;
    } else {
      // La torreta va pegada a la panza: sin esto, el fuselaje propio tapa la vista al mirar hacia delante
      this.hiddenDrone = v.root;
      v.root.visible = false;
      this.camera.fov = 60 / this.zoom;
      this.updateHalconView(v, pos);
    }
    _e.set(this.pitch, this.yaw + Math.PI, 0, 'YXZ');
    _q.setFromEuler(_e);
    this.camera.quaternion.copy(_q);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    // El personaje se ve (quieto) aunque se juegue en primera persona
    if (this.localPlayer.avatar) this.localPlayer.avatar.root.visible = true;
    this.updatePanel(v);
  }

  /** El dron que se escondió de la cámara vuelve a verse (se deja de mirar desde él). */
  showOwnDrone() {
    if (this.hiddenDrone) this.hiddenDrone.visible = true;
    this.hiddenDrone = null;
  }

  /**
   * Halcón: la cámara de la torreta mira el punto fijado (state.lock, del servidor) o la mira en el suelo (su altura la
   * manda el servidor en state.aimY), así que el suelo se queda quieto mientras el dron da la vuelta. Con Shift, vista
   * cenital desde encima de la mira. Deja this.yaw / this.pitch con los ángulos de la cámara.
   */
  updateHalconView(v, pos) {
    const s = v.state;
    const lock = this.locked && Array.isArray(s?.lock) ? s.lock : null;
    const tx = lock ? lock[0] : this.aim.x;
    const tz = lock ? lock[2] : this.aim.z;
    const ty = lock ? lock[1] : Number.isFinite(s?.aimY) ? s.aimY : Number(this.localPlayer.y) || 0;
    const camY = pos.y - HALCON_CAMERA_DROP;
    if (this.topView()) {
      this.camera.position.set(tx, camY, tz);
      this.yaw = 0;
      this.pitch = -Math.PI / 2 + 0.01;
    } else {
      this.camera.position.set(pos.x, camY, pos.z);
      const dx = tx - pos.x;
      const dz = tz - pos.z;
      this.yaw = Math.atan2(dx, dz);
      this.pitch = Math.max(-1.55, Math.min(0.2, Math.atan2(ty - camY, Math.hypot(dx, dz))));
    }
    this.updateLockMarker(lock, this.salvoShots(s));
    this.ui.root.classList.toggle('locked', Boolean(lock));
  }

  /** Impactos que daría ahora la ráfaga con el arma elegida: tres, o los que queden. */
  salvoShots(state) {
    if (this.weapon === 'gun') return 1; // (la torreta dispara al punto: sin marcas en línea)
    return Math.min(SALVO_COUNT, state?.ammo?.[this.weapon] ?? SALVO_COUNT);
  }

  /**
   * Anillo en el suelo sobre el punto fijado y, más pequeños, los otros impactos de la ráfaga en línea hacia la mira
   * (solo los ve quien maneja el Halcón).
   */
  updateLockMarker(lock, shots = SALVO_COUNT) {
    const scene = this.world.scene;
    if (!scene) return;
    if (!this.lockMarker) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide });
      const ring = (r0, r1) => {
        const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 40), mat);
        m.rotation.x = -Math.PI / 2;
        m.renderOrder = 999;
        m.frustumCulled = false;
        scene.add(m);
        return m;
      };
      this.lockMarker = ring(1.1, 1.6);
      this.salvoMarkers = Array.from({ length: SALVO_COUNT - 1 }, () => ring(0.6, 0.95));
    }
    this.lockMarker.visible = Boolean(lock);
    if (lock) {
      this.lockMarker.position.set(lock[0], lock[1] + 0.15, lock[2]);
      const dir = this.salvoDir(lock);
      this.salvoMarkers.forEach((m, i) => {
        const k = i + 1;
        m.visible = k < shots;
        m.position.set(lock[0] + dir.x * SALVO_GAP_M * k, lock[1] + 0.15, lock[2] + dir.z * SALVO_GAP_M * k);
      });
    } else if (this.salvoMarkers) {
      for (const m of this.salvoMarkers) m.visible = false;
    }
  }

  /** Atlas: enemigos a la vista del dron quedan marcados en el minimapa unos segundos. */
  updateSpotting(dt) {
    const id = this.active.atlas;
    const now = performance.now();
    for (const [k, s] of this.spotted) if (s.until < now) this.spotted.delete(k);
    if (!id) return;
    this.spotAccum += dt;
    if (this.spotAccum < SPOT_INTERVAL) return;
    this.spotAccum = 0;
    const v = this.world.getDroneView(id);
    if (!v) return;
    const range = DRONE_TYPES.atlas.spotRange;
    const fx = Math.sin(v.yaw);
    const fz = Math.cos(v.yaw);
    for (const e of this.net.remotePlayers.values()) {
      if (!e.alive || !e.avatar?.root || e.avatarShown === false) continue; // lógico, no el recorte por encuadre
      if (this.net.selfTeam && e.team === this.net.selfTeam) continue;
      const p = e.avatar.root.position;
      const dx = p.x - v.root.position.x;
      const dz = p.z - v.root.position.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.1) continue;
      if ((dx * fx + dz * fz) / d < 0.35) continue; // fuera del campo de la cámara
      this.spotted.set(e.id, { x: p.x, z: p.z, until: now + SPOT_MS });
    }
  }

  // ------------------------------------------------------------------ panel

  createUi() {
    const root = document.createElement('div');
    root.className = 'drone-hud hidden';
    root.innerHTML =
      '<div class="dh-frame"></div><div class="dh-cross"></div>' +
      '<div class="dh-top"><b class="dh-name"></b><span class="dh-hp"><i></i></span></div>' +
      '<div class="dh-weapons"></div><div class="dh-hint"></div>';
    document.body.appendChild(root);
    const chips = document.createElement('div');
    chips.className = 'drone-chips hidden';
    document.body.appendChild(chips);
    return {
      root,
      name: root.querySelector('.dh-name'),
      hp: root.querySelector('.dh-hp i'),
      weapons: root.querySelector('.dh-weapons'),
      hint: root.querySelector('.dh-hint'),
      chips
    };
  }

  updatePanel(v) {
    const s = v.state;
    if (!s) return;
    const spec = DRONE_TYPES[s.type];
    this.ui.name.textContent = spec.name;
    this.ui.hp.style.width = `${Math.max(0, Math.min(100, (s.hp / s.maxHp) * 100))}%`;
    if (s.type === 'halcon') {
      this.ui.weapons.innerHTML = HALCON_WEAPON_IDS.map((w, i) => {
        const n = s.ammo?.[w] ?? 0;
        return `<span class="${w === this.weapon ? 'on' : ''} ${n ? '' : 'empty'}">${i + 1} · ${HALCON_WEAPONS[w].label} ×${n}</span>`;
      }).join('');
      const lock = this.locked && Array.isArray(s.lock) ? s.lock : null;
      const dist = lock ? Math.hypot(lock[0] - v.root.position.x, lock[1] - v.root.position.y, lock[2] - v.root.position.z) : 0;
      // lock[3]: nombre del enemigo, vehículo o dron al que sigue el fijado (el misil lo persigue)
      const who = lock && typeof lock[3] === 'string' ? ` · SIGUIENDO A ${lock[3] || 'un blanco'}` : '';
      const shots = this.salvoShots(s);
      const click = shots > 1 ? `clic: ráfaga de ${shots} en línea hacia la mira` : 'clic: disparar';
      const gun = this.weapon === 'gun';
      this.ui.hint.textContent = lock
        ? `BLANCO FIJADO${who} · ${dist.toFixed(0)} m · ${gun ? 'mantén el clic: torreta' : click} · clic derecho: soltar · Shift: vista cenital · zoom ×${this.zoom.toFixed(1)} · K: volver`
        : `Ratón: mueve la mira por el suelo · clic derecho: fijar${gun ? ' · mantén el clic: torreta' : ' (ráfaga) · clic: disparar uno · 4: torreta'} · Shift: vista cenital · rueda: zoom ×${this.zoom.toFixed(1)} · K: volver`;
    } else {
      this.ui.weapons.innerHTML = '';
      this.ui.hint.textContent = 'W/A/S/D mover · Espacio sube · C baja · choca rápido contra una casa o un enemigo para explotarlo · J: volver';
    }
  }

  /** Recordatorio de los drones guardados o en el aire (abajo a la izquierda). */
  refreshChips() {
    const parts = [];
    for (const type of ['atlas', 'halcon']) {
      const key = type === 'atlas' ? 'J' : 'K';
      const name = DRONE_TYPES[type].name;
      if (this.active[type]) parts.push(`<span class="live">${key} · ${name} en el aire</span>`);
      else if (this.items[type]) parts.push(`<span>${key} · ${name} listo</span>`);
    }
    this.ui.chips.innerHTML = parts.join('');
    this.ui.chips.classList.toggle('hidden', parts.length === 0);
  }
}
