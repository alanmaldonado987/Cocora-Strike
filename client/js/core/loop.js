// client/js/core/loop.js
// Bucle de fotogramas del cliente (requestAnimationFrame) con dt acotado.
//
// Paso fijo: la simulación del jugador local NO depende del framerate. LocalPlayerController acumula el tiempo de
// cada fotograma y avanza la física compartida (shared/physics/playerController.js) en pasos de SIM_DT = 1/60 s,
// los mismos que re-simula el servidor; el render interpola/suaviza entre pasos. Este módulo solo marca el ritmo
// de fotogramas y entrega (dt, elapsed, simDt) a la función de fotograma.
//
// Dos topes (auditoría B7): `dt` (efectos, animación, cámara) se acota a MAX_FRAME_DT; la simulación local recibe el
// tiempo real (`simDt`, hasta MAX_SIM_FRAME_DT). Antes las dos iban con el tope de 0.05 s y por debajo de 20 FPS el
// jugador simulaba menos tiempo del real: a 10 FPS iba a media velocidad (cámara lenta) además de a tirones, porque el
// servidor solo consume los pasos que le llegan.

import * as THREE from 'three';

/** dt máximo por fotograma: evita saltos enormes tras una pestaña en segundo plano o un congelón. */
export const MAX_FRAME_DT = 0.05;
/**
 * Tiempo real máximo que avanza la simulación local en un fotograma (4 FPS = 15 pasos de 1/60 s). Más sería una pausa
 * (pestaña en segundo plano, congelón): no se recupera, y así un fotograma lento no encadena otro más lento.
 */
export const MAX_SIM_FRAME_DT = 0.25;

const _deltas = { dt: 0, simDt: 0 };

/**
 * Los dos dt de un fotograma a partir del tiempo real transcurrido (s). Sin `out` devuelve siempre el mismo objeto
 * (se llama en cada fotograma: sin basura); leer sus campos antes de la siguiente llamada.
 * @param {number} raw
 * @param {{ dt: number, simDt: number }} [out]
 * @returns {{ dt: number, simDt: number }}
 */
export function frameDeltas(raw, out = _deltas) {
  const r = Number.isFinite(raw) && raw > 0 ? raw : 0;
  out.dt = Math.min(MAX_FRAME_DT, r);
  out.simDt = Math.min(MAX_SIM_FRAME_DT, r);
  return out;
}

/**
 * Suma el tiempo del fotograma al acumulador de pasos de la simulación local (s). Lo que no cabe en un paso entero se
 * guarda para el siguiente fotograma; el tope deja pasar un fotograma de MAX_SIM_FRAME_DT con su resto.
 * @param {number} accum
 * @param {number} simDt
 * @param {number} stepDt SIM_DT
 */
export function addSimTime(accum, simDt, stepDt) {
  return Math.min(MAX_SIM_FRAME_DT + stepDt, accum + Math.max(0, simDt || 0));
}

/**
 * @param {(dt: number, elapsed: number, simDt: number) => void} onFrame función de fotograma (actualizar + dibujar)
 * @returns {{ start: () => void, step: () => void }} `step` avanza un fotograma a mano (modo ?debug)
 */
export function createFrameLoop(onFrame) {
  // THREE.Clock está obsoleto desde r183; Timer mide igual (sin pausar al ocultar la pestaña, como Clock:
  // los topes acotan el salto al volver)
  const timer = new THREE.Timer();

  function step() {
    timer.update();
    const { dt, simDt } = frameDeltas(timer.getDelta());
    const elapsed = timer.getElapsed();
    onFrame(dt, elapsed, simDt);
  }

  function animate() {
    requestAnimationFrame(animate);
    step();
  }

  return { start: animate, step };
}
