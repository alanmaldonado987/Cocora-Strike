// server/room/dummies.js
// Muñecos de tiro del modo práctica: participantes quietos, sin IA y con vida infinita (reciben el daño, lo
// muestran y vuelven a vida completa). Aparecen delante del jugador al aterrizar y se pueden traer a donde esté.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { PLAYER_STATE, MOVE_MODE, isSwimmingAt } from '../../shared/mapData.js';
import { dsin, dcos, datan2 } from '../../shared/detMath.js';

/** Distancias (m) de las filas de muñecos y cuántos hay en cada fila: de cerca a tiro de francotirador. */
export const DUMMY_ROWS = Object.freeze([
  { dist: 8, count: 3 },
  { dist: 15, count: 4 },
  { dist: 25, count: 4 },
  { dist: 40, count: 5 },
  { dist: 60, count: 5 },
  { dist: 90, count: 4 },
  { dist: 130, count: 3 }
]);
export const DUMMY_COUNT = DUMMY_ROWS.reduce((n, r) => n + r.count, 0);
/** Separación lateral entre muñecos de una misma fila (m). */
const DUMMY_SPACING = 3.2;

/**
 * Posiciones de los muñecos: filas perpendiculares a la mirada del jugador, cada una más lejos.
 * @param {{x:number,z:number,yaw:number}} anchor
 * @returns {{x:number,z:number}[]}
 */
export function dummyLayout(anchor) {
  // Convención del juego: yaw = atan2(dx, dz) → adelante = (sin yaw, cos yaw)
  const fx = dsin(anchor.yaw || 0);
  const fz = dcos(anchor.yaw || 0);
  const rx = fz;
  const rz = -fx;
  const out = [];
  for (const row of DUMMY_ROWS) {
    const spacing = DUMMY_SPACING + row.dist * 0.04; // más abiertos a lo lejos
    for (let i = 0; i < row.count; i++) {
      const side = (i - (row.count - 1) / 2) * spacing;
      out.push({ x: anchor.x + fx * row.dist + rx * side, z: anchor.z + fz * row.dist + rz * side });
    }
  }
  return out;
}

/** En un escenario pequeño las filas se saldrían o caerían dentro de una casa: van en sus puntos de salida libres. */
function scenarioDummySpots(map, anchor) {
  const dist = (p) => Math.hypot(p.x - anchor.x, p.z - anchor.z);
  return map.spawnPoints.filter((p) => dist(p) > 5).sort((a, b) => dist(a) - dist(b)).slice(0, DUMMY_COUNT);
}

export const dummiesMethods = {
  /** Crea los muñecos (o los mueve si ya existen) delante de `anchor`, mirando hacia él. */
  placePracticeDummies(anchor) {
    if (!this.practice || !anchor) return;
    const spots = this.map.playBounds ? scenarioDummySpots(this.map, anchor) : dummyLayout(anchor);
    const existing = Array.from(this.players.values()).filter((p) => p.isDummy);
    spots.forEach((spot, i) => {
      let d = existing[i];
      if (!d) {
        const id = `dummy_${i}_${this.random().toString(36).slice(2, 7)}`;
        d = this.createFreshParticipant(id, `Muñeco ${i + 1}`, true);
        d.isDummy = true;
        d.ai = null;
        d.equipped = 'fists';
        this.players.set(id, d);
      }
      let { x, z } = spot;
      let y = this.map.getGroundHeightAt(x, z);
      // En el río no: se acerca hacia el jugador hasta pisar tierra
      for (let k = 0; k < 6 && isSwimmingAt(this.map, x, y, z); k++) {
        x = (x + anchor.x) / 2;
        z = (z + anchor.z) / 2;
        y = this.map.getGroundHeightAt(x, z);
      }
      Object.assign(d, {
        x,
        y,
        z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: datan2(anchor.x - x, anchor.z - z),
        pitch: 0,
        alive: true,
        spectating: false,
        hp: d.maxHp,
        state: PLAYER_STATE.GROUND,
        onGround: true,
        moveMode: MOVE_MODE.IDLE,
        isSwimming: false,
        fallPeakY: y
      });
    });
    this.practiceDummiesPlaced = true;
  },

  /** Al aterrizar el primer humano en la práctica, los muñecos aparecen delante de él. */
  maybeSpawnPracticeDummies(p) {
    if (!this.practice || this.practiceDummiesPlaced || p.isBot || p.state !== PLAYER_STATE.GROUND) return;
    this.placePracticeDummies(p);
  },

  /** Petición del jugador (menú de práctica): traer los muñecos delante de él. */
  handlePracticeDummiesHere(socketId) {
    const p = this.players.get(socketId);
    if (!p || p.isBot || !p.alive || p.state !== PLAYER_STATE.GROUND) return;
    this.placePracticeDummies(p);
  },

  removePracticeDummies() {
    for (const [id, p] of this.players.entries()) if (p.isDummy) this.players.delete(id);
    this.practiceDummiesPlaced = false;
  }
};
