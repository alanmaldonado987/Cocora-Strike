// client/js/ui/accountPanel.js
// Panel «Cuenta» del lobby: pedir un código de recuperación (el servidor lo muestra una sola vez) y escribir el de otra
// cuenta para usarla en este navegador. La cuenta vive en el servidor (rust/cocora-server/src/cuentas.rs); aquí solo se piden las dos cosas
// y se muestra la respuesta. El botón aparece cuando el servidor confirma que hay cuenta (enable).

const ERRORS = {
  invalid: 'Ese código no es de ninguna cuenta. Revisa que esté completo.',
  wait: 'Demasiados intentos. Espera unos minutos y vuelve a probar.'
};

/**
 * @param {{ audio?: { init?: () => void, playSelect?: () => void }, onNewCode: () => void, onRecover: (code: string) => void }} deps
 */
export function createAccountPanel({ audio, onNewCode, onRecover }) {
  const $ = (id) => document.getElementById(id);
  const drawer = $('lb-drawer-account');
  const chip = $('lb-account-chip');
  if (!drawer || !chip) return { enable() {}, onRecovery() {}, close() {} };
  const codeEl = $('lb-account-code');
  const copyBtn = $('lb-account-copy');
  const newBtn = $('lb-account-new');
  const input = /** @type {HTMLInputElement} */ ($('lb-account-input'));
  const recoverBtn = $('lb-account-recover');
  const msg = $('lb-account-msg');

  const say = (text, bad = false) => {
    msg.textContent = text;
    msg.classList.toggle('is-error', bad);
  };
  const close = () => drawer.classList.add('hidden');

  chip.addEventListener('click', () => {
    audio?.init?.();
    audio?.playSelect?.();
    say('');
    drawer.classList.remove('hidden');
  });
  drawer.addEventListener('click', (e) => {
    if (e.target === drawer || e.target.closest('.lb-drawer-close')) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  // Las teclas del juego (bailes, chat) no deben saltar mientras se escribe el código
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') recoverBtn.click();
    else if (e.key === 'Escape') close();
  });

  newBtn.addEventListener('click', () => {
    newBtn.disabled = true;
    onNewCode();
    setTimeout(() => (newBtn.disabled = false), 1500); // el servidor admite uno por segundo
  });
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(codeEl.textContent);
      copyBtn.textContent = 'Copiado';
    } catch {
      // Sin permiso para el portapapeles (página sin https, lo normal jugando por la red local desde un teléfono): se
      // selecciona y se copia con la orden antigua; si tampoco vale, queda seleccionado para copiarlo a mano
      getSelection()?.selectAllChildren(codeEl);
      try {
        if (document.execCommand('copy')) copyBtn.textContent = 'Copiado';
      } catch {
        /* queda seleccionado */
      }
    }
  });
  recoverBtn.addEventListener('click', () => {
    const code = input.value.trim();
    if (!code) return;
    say('Buscando la cuenta…');
    onRecover(code);
  });

  return {
    /** El servidor tiene cuenta para este jugador: se muestra el botón. */
    enable() {
      chip.classList.remove('hidden');
    },
    /** Respuesta del servidor: el código nuevo o por qué no valió el escrito. @param {{ code?: string, error?: string }} res */
    onRecovery(res) {
      if (res?.code) {
        codeEl.textContent = res.code;
        codeEl.classList.add('has-code');
        copyBtn.hidden = false;
        copyBtn.textContent = 'Copiar';
        newBtn.textContent = 'Generar otro';
      } else say(ERRORS[res?.error] || 'No se pudo recuperar la cuenta.', true);
    },
    /** La cuenta se recuperó: aviso mientras la página se recarga con sus datos. */
    recovered() {
      say('Cuenta recuperada. Cargando tus datos…');
    },
    close
  };
}
