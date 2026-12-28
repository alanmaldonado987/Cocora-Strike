// client/js/ui/ctfText.js
// Textos del modo Captura la bandera en la interfaz (avisos y marcas de las banderas). Sin dependencias del navegador:
// también lo usan las pruebas.

const LABELS = { A: 'Amarillo', B: 'Azul' };

/**
 * El aviso de lo que le pasó a una bandera, dicho para quien lo lee.
 * @param {{ flag: 'A'|'B', action: 'taken'|'dropped'|'returned'|'captured', playerId?: string|null, playerName?: string|null }} event
 * @param {'A'|'B'|null} myTeam
 * @param {string|null} selfId
 * @returns {{ text: string, tone: 'good'|'bad'|'' }} `tone`: si es buena o mala noticia para tu escuadra
 */
export function ctfFlagBanner(event, myTeam, selfId) {
  const mine = Boolean(myTeam) && event.flag === myTeam;
  const me = Boolean(selfId) && event.playerId === selfId;
  const who = event.playerName || 'Alguien';
  const flag = myTeam ? (mine ? 'tu bandera' : 'la bandera rival') : `la bandera ${LABELS[event.flag] || ''}`.trim();
  const tone = (good) => (!myTeam ? '' : good ? 'good' : 'bad');
  switch (event.action) {
    case 'taken':
      return { text: me ? '¡Tienes la bandera! Llévala a tu base' : mine ? `¡${who} se lleva tu bandera!` : `${who} tiene ${flag}`, tone: tone(!mine) };
    case 'dropped':
      return { text: me ? 'Perdiste la bandera' : mine ? 'Tu bandera está en el suelo: tócala para devolverla' : `${who} soltó ${flag}`, tone: tone(mine) };
    case 'returned':
      return { text: mine ? 'Tu bandera volvió a la base' : `${flag.charAt(0).toUpperCase()}${flag.slice(1)} volvió a su base`, tone: tone(mine) };
    case 'captured':
      return { text: me ? '¡Capturaste la bandera!' : mine ? `${who} capturó tu bandera` : `¡${who} capturó ${flag}!`, tone: tone(!mine) };
    default:
      return { text: '', tone: '' };
  }
}

/**
 * El rótulo de la marca de una bandera en pantalla.
 * @param {{ state: 'base'|'carried'|'dropped', carrier?: string }} flag
 * @param {'A'|'B'} team de quién es la bandera
 * @param {'A'|'B'|null} myTeam
 * @param {Record<string, { name?: string }>} [players] para el nombre de quien la lleva
 */
export function ctfFlagLabel(flag, team, myTeam, players = {}) {
  const mine = Boolean(myTeam) && team === myTeam;
  const name = myTeam ? (mine ? 'Tu bandera' : 'Bandera rival') : `Bandera ${LABELS[team]}`;
  if (flag.state === 'carried') return `${name} · la lleva ${players[flag.carrier]?.name || 'alguien'}`;
  if (flag.state === 'dropped') return `${name} · caída`;
  return name;
}
