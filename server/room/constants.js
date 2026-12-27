// server/room/constants.js
// Constantes y utilidades compartidas por los módulos de la sala.

export const BOT_NAMES = [
  'Don Juancho',
  'Arriero_Quindio',
  'ChapoleraPro',
  'CaciqueCalarca',
  'Yipao_Turbo',
  'SalentoSniper',
  'PalmaDeCera',
  'CafeteroRex'
];

/**
 * Tope de bots de la sala: 8, como siempre. La variable de entorno MAX_BOTS lo sube (hasta 64) para pruebas de carga
 * con más participantes de los que hay a mano (docs/PLAN_COCORA_960.md, fase 0); nunca lo baja de 8.
 */
export const MAX_BOTS = Math.max(8, Math.min(64, Math.floor(Number(process.env.MAX_BOTS)) || 8));

export const TICK_RATE = 20; // Servidor autoritativo a 20 Hz desacoplado del renderizado a 60+ FPS
export const TICK_DT = 1 / TICK_RATE;

export function normalizeAngle(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
