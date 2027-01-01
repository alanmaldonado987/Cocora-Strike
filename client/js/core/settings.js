// client/js/core/settings.js
// Ajustes del jugador (se guardan en el navegador): ratón, campo de visión, volúmenes, calidad gráfica, contador de
// FPS y teclas. Las teclas se reasignan traduciendo la tecla física a la tecla "de fábrica" de esa acción, así el
// resto del juego sigue preguntando por 'KeyW', 'Space'... sin enterarse del cambio.

import { detectMobile } from './autoQuality.js';
import { CAMERA_FEEL_CONFIG } from '../../../shared/config.js';

const STORAGE_KEY = 'cocora.settings.v1';

/** Acciones reasignables: id, tecla de fábrica y nombre. Los números de las armas quedan fijos. */
export const KEY_ACTIONS = Object.freeze([
  { id: 'forward', code: 'KeyW', label: 'Avanzar' },
  { id: 'back', code: 'KeyS', label: 'Retroceder' },
  { id: 'left', code: 'KeyA', label: 'Izquierda' },
  { id: 'right', code: 'KeyD', label: 'Derecha' },
  { id: 'jump', code: 'Space', label: 'Saltar / paracaídas' },
  { id: 'sprint', code: 'ShiftLeft', label: 'Correr' },
  { id: 'crouch', code: 'KeyC', label: 'Agacharse (nadando: mantener para bucear)' },
  { id: 'slide', code: 'ControlLeft', label: 'Deslizarse' },
  { id: 'prone', code: 'KeyX', label: 'Cuerpo a tierra' },
  { id: 'interact', code: 'KeyE', label: 'Recoger / puertas / vehículos' },
  { id: 'seat', code: 'KeyO', label: 'Cambiar de asiento' },
  { id: 'reload', code: 'KeyR', label: 'Recargar' },
  { id: 'dropWeapon', code: 'KeyY', label: 'Soltar arma' },
  { id: 'medkit', code: 'KeyH', label: 'Botiquín' },
  { id: 'bandage', code: 'KeyQ', label: 'Venda' },
  { id: 'drink', code: 'KeyL', label: 'Tomar la bebida' },
  { id: 'backpack', code: 'KeyI', label: 'Mochila (todo lo que llevas)' },
  { id: 'grenade', code: 'KeyG', label: 'Granada' },
  { id: 'parachute', code: 'KeyF', label: 'Paracaídas' },
  { id: 'camera', code: 'KeyV', label: 'Cámara 1ra / 3ra' },
  { id: 'shoulder', code: 'KeyB', label: 'Cambiar de hombro (3ra persona)' },
  { id: 'sight', code: 'AltLeft', label: 'Cambiar mira' },
  { id: 'suppressor', code: 'KeyU', label: 'Poner / quitar silenciador' },
  { id: 'zoom', code: 'KeyZ', label: 'Zoom del francotirador' },
  { id: 'mute', code: 'KeyM', label: 'Silenciar' },
  { id: 'droneAtlas', code: 'KeyJ', label: 'Dron Atlas X1 (lanzar / cámara)' },
  { id: 'droneHalcon', code: 'KeyK', label: 'Halcón MQ-X (lanzar / cámara)' },
  { id: 'emote', code: 'KeyN', label: 'Gestos y bailes' },
  { id: 'ping', code: 'KeyT', label: 'Marcar (dos veces seguidas: enemigo)' },
  { id: 'console', code: 'F2', label: 'Consola de comandos' }
]);

/**
 * Campo de visión (grados, en vertical) que se puede elegir en primera persona. Se guarda como diferencia con el de
 * fábrica (`fov`, 0 = el de siempre). La tercera persona se mueve solo una parte (THIRD_FOV_SHARE): con el campo
 * alto la cámara del hombro se veía muy lejos.
 */
export const FOV_FIRST_MIN = 60;
export const FOV_FIRST_MAX = 110;
export const FOV_OFFSET_MIN = FOV_FIRST_MIN - CAMERA_FEEL_CONFIG.baseFirstFov;
export const FOV_OFFSET_MAX = FOV_FIRST_MAX - CAMERA_FEEL_CONFIG.baseFirstFov;
/** Parte del ajuste que se aplica a la tercera persona (de 70° va de ~63° a ~83°, en vez de 52° a 102°). */
export const THIRD_FOV_SHARE = 0.4;
/** Campo de visión de la tercera persona (grados) con un ajuste `offset`. */
export const thirdPersonFov = (offset = 0) => CAMERA_FEEL_CONFIG.baseThirdFov + offset * THIRD_FOV_SHARE;
/** Grados reales de cada cámara con un ajuste `offset`. */
export const fovDegrees = (offset = 0) => ({ first: CAMERA_FEEL_CONFIG.baseFirstFov + offset, third: Math.round(thirdPersonFov(offset)) });

export const DEFAULT_SETTINGS = Object.freeze({
  sensitivity: 1, // multiplicador de la velocidad del ratón
  adsSensitivity: 1, // multiplicador extra al apuntar (además del ajuste automático por el zoom de la mira)
  invertY: false,
  fov: 0, // grados sobre el campo de visión de fábrica (FOV_OFFSET_MIN .. FOV_OFFSET_MAX)
  // Sacudida de cámara (disparos, explosiones, golpes recibidos; player/gameFeel.js): 0 = nada, 1 = la de fábrica
  shakeIntensity: 1,
  // Inclinación de la cámara y del arma al moverse de lado
  cameraTilt: true,
  viewmodelSize: 0.85, // tamaño del arma y los brazos en pantalla (player/gameFeel.js VIEWMODEL_SIZE)
  shoulderLeft: false, // cámara de tercera persona sobre el hombro izquierdo (tecla B, player/camera.js)
  // Apuntar en tercera persona (clic de la rueda lo alterna): 'sight' = por la mira, en primera persona; 'zoom' = se
  // queda detrás del hombro y la cámara se acerca (player/controller.js isTpAimThroughSight)
  tpAimMode: 'sight',
  outlines: true, // contorno delgado de los demás soldados (player/avatarOutline.js)
  outlineEnemyColor: '#ff3b30',
  outlineAllyColor: '#38bdf8',
  volMaster: 1,
  volMusic: 0.5, // la música a tope tapaba los disparos y los pasos
  volSfx: 1,
  volAmbience: 1,
  volWeapons: 1,
  volExplosions: 1,
  volPlayer: 1,
  volWorld: 1,
  volUi: 1,
  showFps: true,
  // Tope de FPS (0 = sin tope: la frecuencia de la pantalla; 30/45/60/90/120/144): un ritmo estable se nota más fluido
  // que uno que salta entre 25 y 40; en pantallas de 120-165 Hz, 90 o 120 ahorran calor y batería
  fpsCap: 0,
  // Teléfonos: cada imagen dura siempre los mismos refrescos de la pantalla (core/framePacer.js)
  screenSync: true,
  fpsCapAuto: false, // teléfono sin límite elegido a mano: 30 o 60 según su nivel de calidad
  // Gobernador de fotograma (core/frameGovernor.js): baja resolución o detalle solo cuando hace falta, sin recompilar
  autoPerf: true,
  // Brillo (bloom) en luces, fuego y explosiones (core/postFx.js): solo en calidades media y alta
  bloom: true,
  // Color de la imagen (core/postFx.js), solo en calidades media y alta: 'cine' = la paleta de cada mapa (core/cineLook.js);
  // 'suave' = un poco más de saturación y contraste; 'no' = sin retoque
  look: 'cine',
  // Pantalla completa al jugar con el teclado bloqueado: Ctrl+W y otros atajos del navegador no cierran la partida
  lockBrowserKeys: true,
  // Cinemáticas de carga, intro del avión y extracción de ganadores (ui/cinematicOverlay.js)
  cinematics: true,
  keys: {} // id de acción -> tecla física (solo las cambiadas)
});

/** Colores de la imagen que se pueden elegir en Ajustes. */
export const LOOKS = Object.freeze(['cine', 'suave', 'no']);

/** Topes de FPS que se pueden elegir en Ajustes (0, sin tope, aparte). */
export const FPS_CAPS = Object.freeze([30, 45, 60, 90, 120, 144]);

const clamp = (v, a, b, d) => (Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d);
/** Color «#rrggbb» (el que da <input type="color">) o el de fábrica. */
const hexColor = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);

/**
 * Tope de FPS de fábrica de este equipo: 30 en teléfonos y tabletas (calidad «movil», core/quality.js; un ritmo parejo
 * a 30 calienta y gasta menos batería que 40-60 a saltos), sin tope en el escritorio. En Ajustes se puede elegir 60.
 * @param {boolean} [mobile]
 */
export function defaultFpsCap(mobile = detectMobile()) {
  return mobile ? 30 : 0;
}

/** Ajustes limpios (valores fuera de rango o desconocidos vuelven al de fábrica). */
export function sanitizeSettings(raw) {
  return sanitize(raw);
}

function sanitize(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const keys = {};
  if (s.keys && typeof s.keys === 'object') {
    for (const a of KEY_ACTIONS) if (typeof s.keys[a.id] === 'string' && s.keys[a.id].length < 32) keys[a.id] = s.keys[a.id];
  }
  return {
    sensitivity: clamp(+s.sensitivity, 0.2, 3, 1),
    adsSensitivity: clamp(+s.adsSensitivity, 0.3, 2, 1),
    invertY: s.invertY === true,
    fov: clamp(+s.fov, FOV_OFFSET_MIN, FOV_OFFSET_MAX, 0),
    shakeIntensity: clamp(+s.shakeIntensity, 0, 1, 1),
    cameraTilt: s.cameraTilt !== false,
    viewmodelSize: clamp(+s.viewmodelSize, 0.7, 1.1, 0.85),
    shoulderLeft: s.shoulderLeft === true,
    tpAimMode: s.tpAimMode === 'zoom' ? 'zoom' : 'sight',
    outlines: s.outlines !== false,
    outlineEnemyColor: hexColor(s.outlineEnemyColor, '#ff3b30'),
    outlineAllyColor: hexColor(s.outlineAllyColor, '#38bdf8'),
    volMaster: clamp(+s.volMaster, 0, 1, 1),
    // Ajustes guardados antes de bajar la música por defecto (sin `v`): el 100 % era el valor de fábrica, no una
    // elección, así que pasa al 50 %
    volMusic: !s.v && s.volMusic === 1 ? 0.5 : clamp(+s.volMusic, 0, 1, 0.5),
    volSfx: clamp(+s.volSfx, 0, 1, 1),
    volAmbience: clamp(+s.volAmbience, 0, 1, 1),
    volWeapons: clamp(+s.volWeapons, 0, 1, 1),
    volExplosions: clamp(+s.volExplosions, 0, 1, 1),
    volPlayer: clamp(+s.volPlayer, 0, 1, 1),
    volWorld: clamp(+s.volWorld, 0, 1, 1),
    volUi: clamp(+s.volUi, 0, 1, 1),
    showFps: s.showFps !== false,
    screenSync: s.screenSync !== false,
    // Sin elegir nunca (nada guardado): el de fábrica del equipo; 0 guardado = «Sin límite» elegido a mano
    fpsCap: FPS_CAPS.includes(+s.fpsCap) ? +s.fpsCap : s.fpsCap === undefined ? defaultFpsCap() : 0,
    fpsCapAuto: detectMobile() && (typeof s.fpsCapAuto === 'boolean' ? s.fpsCapAuto : s.fpsCap === undefined || +s.fpsCap === defaultFpsCap()),
    autoPerf: s.autoPerf !== false,
    bloom: s.bloom !== false,
    // Antes era una casilla (colorGrade): quien la apagó sigue sin retoque
    look: LOOKS.includes(s.look) ? s.look : s.colorGrade === false ? 'no' : 'cine',
    lockBrowserKeys: s.lockBrowserKeys !== false,
    cinematics: s.cinematics !== false,
    keys,
    v: 2 // versión de los ajustes guardados
  };
}

let current = (() => {
  try {
    return sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
  } catch {
    return sanitize(null);
  }
})();
const listeners = new Set();
let remap = buildRemap(current.keys);

/**
 * Tabla tecla física -> tecla de fábrica. Una tecla de fábrica cuya acción se movió a otra queda sin función
 * (a menos que otra acción la use), para que no haga dos cosas.
 */
function buildRemap(keys) {
  const map = new Map();
  for (const a of KEY_ACTIONS) {
    const phys = keys[a.id];
    if (phys && phys !== a.code) {
      map.set(phys, a.code);
      if (!map.has(a.code)) map.set(a.code, null);
    }
  }
  return map;
}

export function getSettings() {
  return current;
}

/** Cambia ajustes, los guarda y avisa a quien los aplica (audio, cámara, HUD). */
export function updateSettings(patch) {
  // Elegir un límite deja de ser automático
  const auto = 'fpsCapAuto' in patch ? patch.fpsCapAuto : 'fpsCap' in patch && +patch.fpsCap !== current.fpsCap ? false : current.fpsCapAuto;
  current = sanitize({ ...current, ...patch, fpsCapAuto: auto, keys: patch.keys ? { ...patch.keys } : current.keys });
  remap = buildRemap(current.keys);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    /* sin almacenamiento: solo esta sesión */
  }
  for (const fn of listeners) fn(current);
}

export function resetSettings() {
  updateSettings({ ...DEFAULT_SETTINGS, fpsCap: defaultFpsCap(), fpsCapAuto: detectMobile(), keys: {} });
}

export function onSettingsChange(fn) {
  listeners.add(fn);
  fn(current);
  return () => listeners.delete(fn);
}

/**
 * Tecla física -> tecla que entiende el juego (la de fábrica de la acción asignada). null = sin función.
 * @param {string} code KeyboardEvent.code
 */
export function mapKey(code) {
  return remap.has(code) ? remap.get(code) : code;
}

/** Tecla física asignada a una acción (la de fábrica si no se cambió). */
export function keyForAction(id) {
  const a = KEY_ACTIONS.find((x) => x.id === id);
  return current.keys[id] || a?.code;
}

/** Nombre corto y legible de una tecla ("KeyW" -> "W", "ShiftLeft" -> "Shift izq."). */
export function keyLabel(code) {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const names = {
    Space: 'Espacio',
    ShiftLeft: 'Shift izq.',
    ShiftRight: 'Shift der.',
    ControlLeft: 'Ctrl izq.',
    ControlRight: 'Ctrl der.',
    AltLeft: 'Alt',
    Tab: 'Tab',
    CapsLock: 'Bloq Mayús',
    Backquote: '`',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→'
  };
  return names[code] || code;
}

/** Tecla de una acción tal como se muestra en los avisos ("E", "Espacio", "Shift izq."...). */
export function keyHint(id) {
  return keyLabel(keyForAction(id));
}

/** Teclas de movimiento para los avisos: "WASD" de fábrica; si se cambiaron, "I/J/K/L". */
export function moveKeysHint() {
  const keys = ['forward', 'left', 'back', 'right'].map(keyHint);
  return keys.every((k) => k.length === 1) ? keys.join('') : keys.join('/');
}

/**
 * Rellena los elementos con data-keys="accion+accion" (p. ej. "sprint+forward+crouch" o "move") con las teclas
 * configuradas. Se llama al cargar y cada vez que cambian los Ajustes.
 * @param {ParentNode} [root]
 */
export function renderKeyHints(root = document) {
  for (const el of root.querySelectorAll('[data-keys]')) {
    const parts = el.dataset.keys.split('+').map((id) => (id === 'move' ? moveKeysHint() : keyHint(id)));
    const text = parts.join('+');
    el.textContent = el.dataset.keysWrap === 'brackets' ? `[${text}]` : text;
  }
}
