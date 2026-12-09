// client/js/player/dropRequest.js
// Soltar el arma (Y): en primera persona la mano la deja ir (fpInteract 'drop') y el aviso al servidor sale cuando ya
// está fuera (interactTimeline.interactSendAt). Si en ese rato se corta el gesto (disparar, apuntar, recargar, cambiar de
// arma, morir) el arma vuelve y no se avisa. Sin gesto (tercera persona), en el acto. Lógica pura, probada en
// test/dropRequest.test.js.

/**
 * @param {{
 *   play: () => number,           // juega el gesto; lo que dura en primera persona o 0
 *   sendAt: number,               // s desde que empieza el gesto hasta el aviso
 *   stillDropping: () => boolean, // el gesto sigue (sin cortar), con la misma arma, vivo
 *   send: () => void,             // el aviso al servidor
 *   schedule?: (fn: () => void, ms: number) => unknown
 * }} o
 * @returns {number} ms hasta el aviso (0: ya enviado)
 */
export function requestDrop({ play, sendAt, stillDropping, send, schedule = setTimeout }) {
  let played = 0;
  try {
    played = play() || 0;
  } catch {
    played = 0;
  }
  const ms = played > 0 && sendAt > 0 ? sendAt * 1000 : 0;
  if (!ms) {
    send();
    return 0;
  }
  schedule(() => {
    if (stillDropping()) send();
  }, ms);
  return ms;
}
