// client/js/core/renderViewer.js
// Desde dónde se decide qué se dibuja cerca (world.updateRenderBudget): piedras del río y pasto (110 m), coberturas
// (320 m), detalle de los árboles y el centro del mapa de sombras.
//
// Vivo y mirando por sus ojos, es el propio jugador. Pero quien mira a otro (muerto, o recién llegado a una partida en
// curso) tiene su jugador parado en otro sitio: si se decide desde ahí, alrededor del espectado faltan las piedras, el
// pasto y las sombras que el espectado sí ve. Lo mismo con la repetición de la muerte y la cámara del dron.
// Lógica pura: se prueba en Node.

/**
 * @param {{ x: number, y: number, z: number, alive?: boolean, active?: boolean }} player jugador local
 * @param {{ x: number, y: number, z: number } | null | undefined} target a quien sigue la cámara, si mira a otro
 * @param {{ x: number, y: number, z: number }} cameraPos
 * @param {boolean} detached la cámara no va con el jugador aunque esté vivo (repetición de la muerte, vista del dron)
 * @param {{ x: number, y: number, z: number }} out reutilizado entre fotogramas
 * @returns {{ x: number, y: number, z: number }}
 */
export function pickRenderViewer(player, target, cameraPos, detached, out) {
  // En la sala (inactivo) no hay partida que mirar: el jugador, como siempre
  if (!player.active || (player.alive && !detached)) return player;
  const pos = (!player.alive && target) || cameraPos;
  out.x = pos.x;
  out.y = pos.y;
  out.z = pos.z;
  return out;
}
