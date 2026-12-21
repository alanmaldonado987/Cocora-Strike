// client/js/ui/devConsole.js
// Consola del juego: panel arriba de la pantalla con lo escrito y una caja de texto. Se abre y cierra con la tecla de
// la acción «console» (F2 de fábrica, reasignable en Ajustes → Controles); main.js decide cuándo. Los comandos están
// en ui/consoleCommands.js.
// En la caja: Enter ejecuta, ↑/↓ recorren el historial (se guarda en el navegador), Tab completa el nombre del comando
// y Esc cierra. Las teclas no llegan al juego mientras se escribe.

import { runCommandLine, completeCommand } from './consoleCommands.js';

// Palabras de los vehículos y lugares de la Práctica (antes en esta consola)
export { parseDevCommand, parseTeleport, wantsRide, DEV_PLACES } from './devVehicleWords.js';

const HISTORY_KEY = 'cocora.consola.historial';
const HISTORY_MAX = 40;
/** Líneas que se dejan en el panel. */
const LOG_MAX = 200;

function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(list) ? list.filter((s) => typeof s === 'string').slice(-HISTORY_MAX) : [];
  } catch {
    return [];
  }
}

function saveHistory(list) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(-HISTORY_MAX)));
  } catch {
    /* sin almacenamiento: solo esta sesión */
  }
}

/**
 * @param {{
 *   getCommands: () => import('./consoleCommands.js').ConsoleCommand[],
 *   hotkeyLabel?: () => string,
 *   isToggleKey?: (e: KeyboardEvent) => boolean,
 *   onOpen?: () => void,
 *   onClose?: () => void
 * }} deps
 */
export function createDevConsole({ getCommands, hotkeyLabel = () => 'F2', isToggleKey = (e) => e.code === 'F2', onOpen, onClose }) {
  const root = document.createElement('div');
  root.id = 'dev-console';
  root.className = 'dev-console hidden';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Consola de comandos');
  const log = document.createElement('div');
  log.className = 'dc-log';
  log.setAttribute('aria-live', 'polite');
  const form = document.createElement('form');
  form.className = 'dc-form';
  form.autocomplete = 'off';
  const prompt = document.createElement('span');
  prompt.className = 'dc-prompt';
  prompt.textContent = '>';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'dc-input';
  input.maxLength = 200;
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Comando');
  form.append(prompt, input);
  root.append(log, form);
  document.body.appendChild(root);

  let open = false;
  let greeted = false;
  const history = loadHistory();
  let historyPos = history.length;
  let draft = '';

  /** Escribe una línea en el panel. kind: 'info' | 'ok' | 'error' | 'cmd'. */
  function print(text, kind = 'info') {
    const line = document.createElement('div');
    line.className = `dc-line dc-${kind}`;
    line.textContent = String(text); // texto, nunca HTML: los nombres de los jugadores los escribe cualquiera
    log.appendChild(line);
    while (log.childElementCount > LOG_MAX) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
  }

  function clear() {
    log.replaceChildren();
  }

  function setOpen(next) {
    if (next === open) return;
    open = next;
    root.classList.toggle('hidden', !open);
    if (open) {
      if (!greeted) {
        greeted = true;
        print(`Consola de Cocora Strike. Escribe «ayuda» para ver los comandos; ${hotkeyLabel()} o Esc la cierran.`, 'ok');
      }
      onOpen?.();
      input.focus({ preventScroll: true });
    } else {
      input.blur();
      onClose?.();
    }
  }

  function submit() {
    const line = input.value.trim();
    input.value = '';
    draft = '';
    if (!line) return;
    if (history[history.length - 1] !== line) history.push(line);
    if (history.length > HISTORY_MAX) history.splice(0, history.length - HISTORY_MAX);
    historyPos = history.length;
    saveHistory(history);
    print(`> ${line}`, 'cmd');
    runCommandLine(line, getCommands(), print);
  }

  function browseHistory(step) {
    if (!history.length) return;
    if (historyPos === history.length) draft = input.value;
    historyPos = Math.max(0, Math.min(history.length, historyPos + step));
    input.value = historyPos === history.length ? draft : history[historyPos];
    // El cursor al final (con ↑ el navegador lo dejaría al principio)
    requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
  }

  function complete() {
    const value = input.value.trimStart();
    if (/\s/.test(value)) return; // solo el nombre del comando
    const matches = completeCommand(value, getCommands());
    if (matches.length === 1) input.value = `${matches[0]} `;
    else if (matches.length > 1) {
      // Lo que tienen en común, y si no avanza, la lista
      let common = matches[0];
      for (const m of matches) while (!m.startsWith(common)) common = common.slice(0, -1);
      if (common.length > value.replace(/^\/+/, '').length) input.value = common;
      else print(matches.join('   '));
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });

  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // que las teclas no muevan al jugador ni abran otros menús
    // Esc, o la tecla de la consola si no escribe una letra (reasignada a «P», la P se escribe)
    if (e.key === 'Escape' || (isToggleKey(e) && e.key.length !== 1 && !e.repeat)) {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      browseHistory(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      browseHistory(1);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      complete();
    }
  });
  input.addEventListener('keyup', (e) => e.stopPropagation());
  // Clics y rueda dentro del panel no llegan al juego (disparar, cambiar de arma)
  for (const t of ['mousedown', 'mouseup', 'wheel', 'pointerdown', 'contextmenu']) {
    root.addEventListener(t, (e) => e.stopPropagation(), { passive: t === 'wheel' });
  }
  // Clic en lo escrito: el foco vuelve a la caja (salvo si se está seleccionando texto para copiarlo)
  log.addEventListener('mouseup', () => {
    if (!window.getSelection()?.toString()) input.focus({ preventScroll: true });
  });

  return {
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!open),
    isOpen: () => open,
    /** ¿El foco está en la caja de la consola? */
    owns: (el) => el === input,
    print,
    clear
  };
}
