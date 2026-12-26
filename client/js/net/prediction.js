// client/js/net/prediction.js
// Predicción del lado del cliente y reconciliación con el estado autoritativo del servidor.
// Métodos mezclados en LocalPlayerController.prototype (usan `this` como el jugador local):
// - flushPendingNetworkSteps: entrega al NetworkManager los pasos de simulación pendientes de envío.
// - resetPredictionBuffers: limpia acumuladores y colas de pasos sin confirmar.
// - reconcileWithServer: re-simula los pasos no confirmados desde el snapshot del servidor y suaviza el error.
// - wasmStep: el paso del WASM (?simwasm, net/wasmSim.js) si la predicción lo usa.

import { PLAYER_STATE } from '/shared/mapData.js';
import { PREDICTION_CARRY_FIELDS, resimulateFromServer } from '/shared/physics/reconcile.js';
import { vehicleStateFromRow } from '../player/vehicleDriving.js';

/** Error (m) entre la predicción y la re-simulación desde el servidor a partir del cual se corrige al jugador. */
const CORRECTION_MIN_ERROR = 0.015;

/**
 * Con qué se predice, según la URL (fase 1f-1 de docs/MIGRACION_RUST.md): `?simwasm` con el WASM y `?simwasm=sombra`
 * con stepPlayer, comparando cada paso con el WASM. Sin el parámetro, null: la predicción de siempre, en JS.
 * @param {URLSearchParams} params
 * @returns {'wasm' | 'sombra' | null}
 */
export function simWasmModeFromUrl(params) {
  if (!params.has('simwasm')) return null;
  return params.get('simwasm') === 'sombra' ? 'sombra' : 'wasm';
}

/**
 * Lo mismo para las tablas del `world_tick` (`?protowasm`, net/wasmProto.js). Está aquí y no allá para saber el modo
 * pedido sin cargar ese módulo: el informe de la partida debe decirlo aunque no cargue.
 * @param {URLSearchParams} params
 * @returns {'wasm' | 'sombra' | null}
 */
export function protoWasmModeFromUrl(params) {
  if (!params.has('protowasm')) return null;
  return params.get('protowasm') === 'sombra' ? 'sombra' : 'wasm';
}

export const predictionMethods = {
  /**
   * El paso de `this.wasmSim` (net/wasmSim.js), o undefined (stepPlayer) sin simulador. También tras un fallo del WASM:
   * el simulador da entonces stepPlayer y cuenta el paso en `fallbacks`, que si no parecería que corrió en Rust.
   * @returns {((state: any, input: any, dt: number, map: any, options?: any) => any) | undefined}
   */
  wasmStep() {
    return this.wasmSim?.step;
  },

  flushPendingNetworkSteps() {
    if (this.pendingNetSteps.length === 0) return null;
    const n = Math.min(12, this.pendingNetSteps.length);
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const s = this.pendingNetSteps[i];
      // Solo lo que el servidor valida (rust/cocora-server/src/limpieza.rs): `equipped` no viaja en cada paso
      out[i] = { seq: s.seq, moveX: s.moveX, moveZ: s.moveZ, yaw: s.yaw, pitch: s.pitch, buttons: s.buttons };
    }
    this.pendingNetSteps.splice(0, n);
    return out;
  },

  resetPredictionBuffers() {
    this.simAccum = 0;
    this.queuedButtonsMask = 0;
    this.pendingNetSteps.length = 0;
    this.unackedSteps.length = 0;
    this._lastAckCarry = null;
    this.reconcileOffsetX = 0;
    this.reconcileOffsetY = 0;
    this.reconcileOffsetZ = 0;
    this._simPrevX = undefined;
    this.prevJumpHeld = false;
    this.prevCrouchHeld = false;
    this.prevSlideHeld = false;
  },

  /**
   * @param {Record<string, any>} meSnapshot
   * @param {any} mapData
   * @param {Record<string, any> | null} [vehRow] fila (del mismo tick) del vehículo en que va: el conductor re-simula
   *   su vehículo desde ella
   */
  reconcileWithServer(meSnapshot, mapData, vehRow = null) {
    if (!meSnapshot || !mapData || this.state === PLAYER_STATE.PLANE || !this.alive) return;
    const ackSeq = meSnapshot.lastSeq || 0;
    if (ackSeq <= 0) return;
    this.syncVehicleFromServer?.(meSnapshot, vehRow);
    const driving = meSnapshot.state === PLAYER_STATE.VEHICLE && meSnapshot.seat === 0 && vehRow && this.vehiclePred;

    while (this.unackedSteps.length > 0 && this.unackedSteps[0].seq <= ackSeq) {
      const acked = this.unackedSteps.shift();
      if (acked.carry) this._lastAckCarry = acked.carry;
    }

    const probe = this._reconcileProbe;
    // Con ?simwasm se re-simula con el mismo paso que predice, sobre el mapa tal como está ahora (puertas, contenedores…)
    const paso = this.wasmStep();
    if (paso) this.wasmSim.syncMap(mapData, meSnapshot.x, meSnapshot.z);
    // Se retoma el estado interno (temporizadores de slide, coyote, vault, botones previos...) tal y como
    // estaba en lastSeq, no el actual: ver shared/physics/reconcile.js
    resimulateFromServer(probe, meSnapshot, this._lastAckCarry, this, this.unackedSteps, mapData, {
      reloading: this.reloading,
      eventsOut: this._reconcileEvents,
      vaultVehicles: this._vaultVehicles ?? null,
      vehicleSnap: driving ? vehicleStateFromRow(vehRow, (this._vehSnapRow ??= {})) : null,
      paso
    });
    // Conduciendo, la predicción del vehículo sigue a la re-simulación (el cuerpo va sentado en él)
    if (driving && probe.vehicle) Object.assign(this.vehiclePred, probe.vehicle);

    // En la Luna del Río se corrige el lugar dentro de la cabina, no la posición del mundo (la pone la cabina, main.js): los
    // relojes difieren unos milisegundos y ese desfase no es un error
    const ride = this.ridingAttraction;
    if (ride?.type === 'ferris') {
      const pr = probe.ridingAttraction;
      if (ride.phase === 'in' && pr && pr !== ride && Math.abs(meSnapshot.y - this.y) < 1.5) {
        ride.seated = pr.seated;
        if (Math.hypot(pr.lx - ride.lx, pr.lz - ride.lz) > 0.15) {
          ride.lx = pr.lx;
          ride.lz = pr.lz;
        }
      }
      return;
    }

    const errX = this.x - probe.x;
    const errY = this.y - probe.y;
    const errZ = this.z - probe.z;
    const errDist = Math.hypot(errX, errY, errZ);
    if (errDist < CORRECTION_MIN_ERROR) return;
    // Para medir (?debug: __cocoro.simWasm()): predecir con el WASM no debe corregir más que con JS
    this.predStats.corrections++;

    const prevRenderX = this.x + this.reconcileOffsetX;
    const prevRenderY = this.y + this.reconcileOffsetY;
    const prevRenderZ = this.z + this.reconcileOffsetZ;

    // El tramo de interpolación de render se mueve con la corrección: si no, la mezcla prev→actual
    // reintroducía parte del error que el suavizado de reconciliación acaba de ocultar
    if (this._simPrevX !== undefined) {
      this._simPrevX += probe.x - this.x;
      this._simPrevY += probe.y - this.y;
      this._simPrevZ += probe.z - this.z;
    }
    this.x = probe.x;
    this.y = probe.y;
    this.z = probe.z;
    this.vx = probe.vx;
    this.vz = probe.vz;
    this.vy = probe.vy;
    this.onGround = probe.onGround;
    this.state = probe.state;
    // La postura y los temporizadores deben seguir a la trayectoria corregida: si no, el cliente seguía
    // "deslizándose" localmente desde una posición que ya no le corresponde
    this.isSliding = probe.isSliding;
    this.isCrouching = probe.isCrouching;
    this.isProne = probe.isProne;
    this.isDiving = probe.isDiving;
    for (const k of PREDICTION_CARRY_FIELDS) this[k] = probe[k];

    if (errDist >= 2.0) {
      this.reconcileOffsetX = 0;
      this.reconcileOffsetY = 0;
      this.reconcileOffsetZ = 0;
    } else {
      this.reconcileOffsetX = prevRenderX - this.x;
      this.reconcileOffsetY = prevRenderY - this.y;
      this.reconcileOffsetZ = prevRenderZ - this.z;
    }
  }
};
