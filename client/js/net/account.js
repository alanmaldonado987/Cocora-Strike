// client/js/net/account.js
// Código de cuenta de este navegador: 32 caracteres al azar (192 bits) que se crean la primera vez y se presentan al entrar
// a la sala. El servidor guarda con él los datos del jugador (rust/cocora-server/src/cuentas.rs). Quien borra los datos del navegador
// pierde el código y, con él, la cuenta. Es un secreto: no se muestra ni se pone en una dirección.

const ACCOUNT_KEY = 'cocora.cuenta';
const TOKEN_RE = /^[\w-]{32}$/;

/** @returns {string | null} null si el navegador no deja guardar (sin cuenta: todo sigue en esta sesión) */
export function accountToken() {
  try {
    const saved = localStorage.getItem(ACCOUNT_KEY);
    if (saved && TOKEN_RE.test(saved)) return saved;
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const token = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
    localStorage.setItem(ACCOUNT_KEY, token);
    return localStorage.getItem(ACCOUNT_KEY) === token ? token : null;
  } catch {
    return null;
  }
}
