// client/js/ui/loadoutPicker.js
// Selector de la sala: personaje (uniforme) y arma con la que se aparece en el mapa. Se guarda en el navegador
// y se envía al servidor, que valida y reparte el arma al iniciar la partida.
import { CHARACTER_OPTIONS, STARTING_WEAPON_OPTIONS, sanitizeLoadout } from '/shared/loadout.js';

const STORAGE_KEY = 'cocora.loadout.v1';

export function loadSavedLoadout() {
  try {
    return sanitizeLoadout(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
  } catch {
    return sanitizeLoadout(null);
  }
}

function saveLoadout(loadout) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(loadout));
  } catch {
    /* almacenamiento no disponible: se usa solo en esta sesión */
  }
}

function fillSelect(select, options, value) {
  if (!select) return;
  select.replaceChildren(
    ...options.map((o) => {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = o.label;
      return opt;
    })
  );
  select.value = value;
}

/**
 * Llena los dos selects y avisa cada cambio.
 * @param {{ characterSelect: HTMLSelectElement|null, weaponSelect: HTMLSelectElement|null, onChange: (l: {character: string, weapon: string}) => void }} opts
 */
export function createLoadoutPicker({ characterSelect, weaponSelect, onChange }) {
  let current = loadSavedLoadout();
  fillSelect(characterSelect, CHARACTER_OPTIONS, current.character);
  fillSelect(weaponSelect, STARTING_WEAPON_OPTIONS, current.weapon);
  const update = () => {
    current = sanitizeLoadout({ character: characterSelect?.value, weapon: weaponSelect?.value });
    saveLoadout(current);
    onChange?.(current);
  };
  characterSelect?.addEventListener('change', update);
  weaponSelect?.addEventListener('change', update);
  return {
    get: () => ({ ...current })
  };
}
