// client/js/ui/devConsole.js
// Consola de comandos de la partida de práctica: se abre con º (la tecla de arriba a la izquierda) o F2, se escribe un
// comando y Enter. Hace aparecer delante de uno un vehículo listo para usar (el servidor lo crea; solo en práctica).
//
//   helicoptero | heli        → helicóptero
//   carro | auto [tipo]       → carro (taxi por defecto; tipos: taxi, spark, tesla, swift, hummer)
//   moto [tipo]               → moto (tipos: akt, gixxer, gsxr, boxer)
//   bici                      → bicicleta
//   ayuda                     → lista de comandos

/** Palabra del comando → tipo de vehículo (shared/vehicles.js) */
const VEHICLE_WORDS = Object.freeze({
  helicoptero: 'helicopter',
  helicóptero: 'helicopter',
  heli: 'helicopter',
  helicopter: 'helicopter',
  carro: 'taxi_co',
  auto: 'taxi_co',
  taxi: 'taxi_co',
  spark: 'spark_gt',
  tesla: 'tesla_m3',
  swift: 'suzuki_swift',
  hummer: 'hummer',
  camioneta: 'hummer',
  moto: 'moto',
  akt: 'akt_nkd',
  gixxer: 'suzuki_gixxer',
  gsxr: 'suzuki_gsxr',
  boxer: 'bajaj_boxer',
  bici: 'bicycle',
  bicicleta: 'bicycle'
});

/**
 * Traduce lo escrito a un tipo de vehículo (o null). «carro spark» y «spark» dan lo mismo.
 * @param {string} text
 * @returns {string | null}
 */
export function parseDevCommand(text) {
  const words = String(text || '').trim().toLowerCase().split(/\s+/).filter((w) => w && !RIDE_WORDS.has(w));
  if (!words.length) return null;
  if (words[0] === 'spawn' || words[0] === 'aparecer') words.shift();
  const [first, second] = words;
  if (second && VEHICLE_WORDS[second] && (first === 'carro' || first === 'auto' || first === 'moto')) return VEHICLE_WORDS[second];
  return VEHICLE_WORDS[first] || null;
}

/**
 * Lugares del Gran Malecón para «ir …» (corredor unido: cx a lo largo del malecón, cz del río hacia la ciudad).
 * También «ir <cx> <cz>».
 */
export const DEV_PLACES = Object.freeze({
  central: [-560, 4],
  norte: [-250, 4],
  plaza: [60, 30],
  sur: [300, 4],
  campina: [427, -20],
  'campiña': [427, -20],
  batiente: [649, -20],
  levadizo: [649, -20],
  aleta: [736, 0],
  fin: [800, 4]
});
/**
 * «ir central», «ir 100 -20» → [x, z] del mundo, o null.
 * @param {string} text
 */
export function parseTeleport(text) {
  const w = String(text || '').trim().toLowerCase().split(/\s+/);
  if (w[0] !== 'ir' && w[0] !== 'tp') return null;
  let c = DEV_PLACES[w[1]];
  if (!c && w.length >= 3 && Number.isFinite(Number(w[1])) && Number.isFinite(Number(w[2]))) c = [Number(w[1]), Number(w[2])];
  if (!c) return null;
  return [(c[0] - c[1]) * Math.SQRT1_2, (c[0] + c[1]) * Math.SQRT1_2];
}

/** Palabras que piden subirse de una vez al vehículo que aparece («moto akt subir»). */
const RIDE_WORDS = new Set(['subir', 'montar', 'subirme', 'montarme']);
/** ¿El comando pide subirse de una vez? */
export function wantsRide(text) {
  return String(text || '').toLowerCase().split(/\s+/).some((w) => RIDE_WORDS.has(w));
}

/**
 * @param {{ onSpawn: (type: string, ride?: boolean) => void, onTeleport?: (x: number, z: number) => void, onToast: (msg: string) => void, onClose: () => void, canUse: () => boolean }} opts
 */
export function createDevConsole(opts) {
  const box = document.createElement('div');
  box.id = 'devConsole';
  box.style.cssText =
    'position:fixed;left:50%;bottom:110px;transform:translateX(-50%);z-index:9000;display:none;width:min(560px,90vw);' +
    'background:rgba(10,14,20,0.88);border:1px solid rgba(250,204,21,0.6);border-radius:10px;padding:10px 12px;' +
    'font:14px/1.4 system-ui,sans-serif;color:#e5e7eb;box-shadow:0 8px 24px rgba(0,0,0,0.45)';
  const hint = document.createElement('div');
  hint.style.cssText = 'color:#facc15;font-weight:600;margin-bottom:6px';
  hint.textContent = 'Consola · escribe un comando y Enter (Esc para cerrar)';
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'helicoptero · carro · moto · taxi · spark · tesla · hummer · bici · ayuda';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.style.cssText =
    'width:100%;box-sizing:border-box;background:#0b1220;color:#f8fafc;border:1px solid #334155;border-radius:6px;' +
    'padding:8px 10px;font:15px ui-monospace,monospace;outline:none';
  box.append(hint, input);
  document.body.appendChild(box);
  let open = false;

  const close = () => {
    if (!open) return;
    open = false;
    box.style.display = 'none';
    input.blur();
    opts.onClose();
  };

  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || e.code === 'Backquote' || e.code === 'F2') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const text = input.value;
    input.value = '';
    if (/^\s*(ayuda|help|\?)\s*$/i.test(text)) {
      opts.onToast('Comandos: helicoptero, carro [taxi|spark|tesla|swift|hummer], moto [akt|gixxer|gsxr|boxer], bici · agrega «subir» para montarte de una vez · ir central|norte|plaza|sur|campiña|batiente|aleta|fin');
      return;
    }
    const tp = parseTeleport(text);
    if (tp) {
      opts.onTeleport?.(tp[0], tp[1]);
      close();
      return;
    }
    const type = parseDevCommand(text);
    if (!type) {
      opts.onToast(`Comando desconocido: «${text.trim()}». Escribe «ayuda».`);
      return;
    }
    opts.onSpawn(type, wantsRide(text));
    close();
  });

  return {
    isOpen: () => open,
    toggle() {
      if (open) {
        close();
        return;
      }
      if (!opts.canUse()) {
        opts.onToast('La consola de vehículos solo funciona en partidas de Práctica');
        return;
      }
      open = true;
      box.style.display = 'block';
      document.exitPointerLock?.();
      setTimeout(() => input.focus(), 0);
    },
    close
  };
}
