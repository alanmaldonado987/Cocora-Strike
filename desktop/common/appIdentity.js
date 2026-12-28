// desktop/common/appIdentity.js
// Nombre y carpeta de datos del cliente de escritorio. Se fija antes de pedir la instancia única, para que valga también al
// ejecutarlo desde el código.

import path from 'node:path';

/**
 * @param {import('electron').App} app
 * @param {string} name 'Cocora Strike'
 */
export function setAppIdentity(app, name) {
  app.setName(name);
  app.setPath('userData', path.join(app.getPath('appData'), name));
}

export const ICON_PATH = path.resolve(import.meta.dirname, '..', 'icon.png');
