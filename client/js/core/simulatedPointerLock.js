// client/js/core/simulatedPointerLock.js
// Captura del mouse simulada para los navegadores automatizados (Playwright, Puppeteer: navigator.webdriver). Un Chrome
// invisible que captura de verdad encierra el cursor real del equipo en una ventana que nadie ve. Se cambia la API del
// navegador, y no cada sitio que la usa, para que también cubra los scripts sueltos. A los jugadores no les cambia nada.

/**
 * @param {any} [win]
 * @returns {boolean} si quedó simulada
 */
export function installSimulatedPointerLock(win = window) {
  if (!win.navigator.webdriver) return false;
  const { document } = win;
  /** @type {any} */
  let locked = null;
  // Como en el navegador, el cambio y su aviso llegan después de la llamada
  const setLocked = (element) => Promise.resolve().then(() => {
    if (locked === element) return;
    locked = element;
    document.dispatchEvent(new Event('pointerlockchange'));
  });
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => locked });
  document.exitPointerLock = () => { setLocked(null); };
  win.Element.prototype.requestPointerLock = function requestPointerLock() { return setLocked(this); };
  return true;
}
