// server/accounts.js
// Cuentas de los jugadores en SQLite (datos/cuentas.db; DATA_DIR para otra carpeta).
//
// - No hay usuario ni contraseña: el navegador guarda un código al azar (client/js/net/account.js) y lo presenta al entrar a
//   la sala. Aquí solo se guarda su huella (SHA-256), que es la llave de la cuenta: con la base de datos en la mano no se
//   puede entrar como otro. La IP queda anotada como dato, no identifica a nadie (cambia, y una casa entera comparte una).
// - Los datos van en una columna JSON: { nombre, stats: { games, wins, kills }, loadout, skins, novedades }.
// - Migración: la primera vez el navegador sube lo que tenía guardado (importOnce); desde ahí manda el servidor y lo del
//   navegador es solo una copia.
// - Recuperación: la cuenta puede tener un código de 16 caracteres (newRecoveryCode) que el jugador anota. Al escribirlo en
//   otro navegador (recover), ese navegador queda enlazado a la cuenta (tabla accesos) y resolve() lo lleva a ella. De ese
//   código también se guarda solo la huella. Generar otro anula el anterior.
// - Usa node:sqlite (Node 22.5 o más). Con un Node anterior no hay cuentas y el juego sigue como antes, con lo del navegador.

import { createHash, randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeLoadout } from '../shared/loadout.js';
import { sanitizeWeaponSkins } from '../shared/weaponVariants.js';

/** Forma del código de cuenta: 32 caracteres base64url (192 bits). */
export const ACCOUNT_TOKEN_RE = /^[\w-]{32}$/;
/** Topes de lo que sube el navegador en la migración (viene del cliente: se puede falsear). */
export const IMPORT_LIMITS = { games: 20_000, kills: 400_000 };

/** Letras y números del código de recuperación: sin los que se confunden al copiar a mano (I, L, O, U, 0, 1). */
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const RECOVERY_LENGTH = 16;

/**
 * Lo que el jugador escribió, sin guiones ni espacios y en mayúsculas. @param {unknown} text
 * @returns {string | null} null si no tiene forma de código
 */
export function normalizeRecoveryCode(text) {
  if (typeof text !== 'string' || text.length > 64) return null;
  const code = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === RECOVERY_LENGTH && [...code].every((c) => RECOVERY_ALPHABET.includes(c)) ? code : null;
}

const recoveryHash = (code) => createHash('sha256').update(`recupera:${code}`).digest('base64url');

/** @param {string} token @returns {string} llave de la cuenta */
export const accountKey = (token) => createHash('sha256').update(token).digest('base64url');

const int = (v, max) => Math.min(max, Math.max(0, Math.floor(Number(v)) || 0));

/** @param {unknown} s @returns {{ games: number, wins: number, kills: number }} */
export function sanitizeStats(s) {
  const o = s && typeof s === 'object' ? /** @type {any} */ (s) : {};
  const games = int(o.games, IMPORT_LIMITS.games);
  return { games, wins: Math.min(games, int(o.wins, IMPORT_LIMITS.games)), kills: int(o.kills, IMPORT_LIMITS.kills) };
}

/**
 * Lo que el navegador sube una vez. Todo pasa por los mismos filtros que en la sala.
 * @param {unknown} p
 */
export function sanitizeImport(p) {
  const o = p && typeof p === 'object' ? /** @type {any} */ (p) : {};
  return {
    stats: sanitizeStats(o.stats),
    loadout: sanitizeLoadout(o.loadout),
    skins: sanitizeWeaponSkins(o.skins),
    novedades: int(o.novedades, 1_000_000)
  };
}

const emptyData = () => ({ nombre: '', stats: { games: 0, wins: 0, kills: 0 }, loadout: null, skins: null, novedades: 0 });

/**
 * ¿Ganó este jugador? Igual que en el cliente: en Equipos y Resurgimiento gana el bando; en Battle Royale y Carrera de
 * armas, una persona.
 * @param {{ winnerId?: string | null, teams?: { kind?: string, winner?: string | null } | null }} over GAME_OVER
 * @param {{ id: string, team?: string | null }} row su fila del ranking
 */
export function wonMatch(over, row) {
  if (over.teams && over.teams.kind !== 'gungame') return Boolean(over.teams.winner) && row.team === over.teams.winner;
  return over.winnerId === row.id;
}

/**
 * @param {{ file: string, now?: () => number }} opts file: ruta de la base (':memory:' en las pruebas)
 * @returns {Promise<AccountStore | null>} null si este Node no trae node:sqlite
 */
export async function openAccountStore({ file, now = Date.now }) {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    return null;
  }
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  return new AccountStore(new DatabaseSync(file), now);
}

export class AccountStore {
  /** @param {any} db @param {() => number} now */
  constructor(db, now) {
    this.db = db;
    this.now = now;
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS cuentas (
        llave   TEXT PRIMARY KEY,
        creada  INTEGER NOT NULL,
        vista   INTEGER NOT NULL,
        ip      TEXT NOT NULL DEFAULT '',
        migrada INTEGER NOT NULL DEFAULT 0,
        datos   TEXT NOT NULL
      ) WITHOUT ROWID;
      -- Navegadores enlazados con el código de recuperación: su llave lleva a la cuenta de otro
      CREATE TABLE IF NOT EXISTS accesos (
        llave  TEXT PRIMARY KEY,
        cuenta TEXT NOT NULL
      ) WITHOUT ROWID;
    `);
    // Bases creadas antes del código de recuperación: se les agrega la columna
    if (!db.prepare('PRAGMA table_info(cuentas)').all().some((c) => c.name === 'recupera')) db.exec('ALTER TABLE cuentas ADD COLUMN recupera TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS cuentas_recupera ON cuentas (recupera) WHERE recupera IS NOT NULL');
    this.qGet = db.prepare('SELECT migrada, datos FROM cuentas WHERE llave = ?');
    this.qNew = db.prepare('INSERT INTO cuentas (llave, creada, vista, ip, datos) VALUES (?, ?, ?, ?, ?)');
    this.qSeen = db.prepare('UPDATE cuentas SET vista = ?, ip = ? WHERE llave = ?');
    this.qData = db.prepare('UPDATE cuentas SET datos = ? WHERE llave = ?');
    this.qImport = db.prepare('UPDATE cuentas SET datos = ?, migrada = 1 WHERE llave = ? AND migrada = 0');
    this.qCount = db.prepare('SELECT count(*) AS n FROM cuentas');
    this.qLinked = db.prepare('SELECT cuenta FROM accesos WHERE llave = ?');
    this.qLink = db.prepare('INSERT INTO accesos (llave, cuenta) VALUES (?, ?) ON CONFLICT (llave) DO UPDATE SET cuenta = excluded.cuenta');
    this.qUnlink = db.prepare('DELETE FROM accesos WHERE llave = ?');
    this.qSetRecovery = db.prepare('UPDATE cuentas SET recupera = ? WHERE llave = ?');
    this.qByRecovery = db.prepare('SELECT llave FROM cuentas WHERE recupera = ?');
  }

  /** Cuenta a la que lleva la llave de un navegador: la suya, o la que recuperó con un código. @param {string} key */
  resolve(key) {
    return this.qLinked.get(key)?.cuenta || key;
  }

  /**
   * Código de recuperación nuevo para la cuenta (el anterior deja de servir). Solo se ve aquí: se guarda su huella.
   * @param {string} key @returns {string | null} con guiones cada cuatro, para anotarlo
   */
  newRecoveryCode(key) {
    if (!this.get(key)) return null;
    let code = '';
    for (let i = 0; i < RECOVERY_LENGTH; i++) code += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
    this.qSetRecovery.run(recoveryHash(code), key);
    return code.match(/.{4}/g).join('-');
  }

  /**
   * Un navegador presenta un código de recuperación: desde ahora su llave lleva a esa cuenta.
   * @param {unknown} text lo que escribió el jugador @param {string} browserKey llave propia de ese navegador
   * @returns {string | null} llave de la cuenta recuperada, o null si el código no es de ninguna
   */
  recover(text, browserKey) {
    const code = normalizeRecoveryCode(text);
    const target = code ? this.qByRecovery.get(recoveryHash(code))?.llave : null;
    if (!target) return null;
    if (target === browserKey) this.qUnlink.run(browserKey); // es la suya de siempre: vuelve a ella
    else this.qLink.run(browserKey, target);
    return target;
  }

  /** @param {string} key @returns {{ migrated: boolean, data: ReturnType<typeof emptyData> } | null} */
  get(key) {
    const row = this.qGet.get(key);
    if (!row) return null;
    return { migrated: row.migrada === 1, data: { ...emptyData(), ...JSON.parse(row.datos) } };
  }

  /**
   * El jugador se presenta: crea la cuenta si no existe y anota cuándo y desde dónde entró.
   * @param {string} key @param {{ ip?: string, name?: string }} [info]
   */
  touch(key, { ip = '', name = '' } = {}) {
    const t = this.now();
    let acc = this.get(key);
    if (!acc) {
      acc = { migrated: false, data: emptyData() };
      this.qNew.run(key, t, t, ip, JSON.stringify(acc.data));
    } else this.qSeen.run(t, ip, key);
    if (name && acc.data.nombre !== name) this.patch(key, { nombre: name });
    return this.get(key);
  }

  /** Cambia campos de los datos. @param {string} key @param {Partial<ReturnType<typeof emptyData>>} fields */
  patch(key, fields) {
    const acc = this.get(key);
    if (!acc) return null;
    this.qData.run(JSON.stringify({ ...acc.data, ...fields }), key);
    return this.get(key);
  }

  /**
   * Migración desde el navegador: solo vale la primera vez. @param {string} key @param {unknown} payload
   * @returns {boolean} si se aplicó
   */
  importOnce(key, payload) {
    const acc = this.get(key);
    if (!acc || acc.migrated) return false;
    const clean = sanitizeImport(payload);
    return this.qImport.run(JSON.stringify({ ...acc.data, ...clean }), key).changes === 1;
  }

  /** Suma una partida terminada. @param {string} key @param {{ kills: number, won: boolean }} result */
  addMatch(key, { kills, won }) {
    const acc = this.get(key);
    if (!acc) return null;
    const s = acc.data.stats;
    return this.patch(key, { stats: { games: s.games + 1, wins: s.wins + (won ? 1 : 0), kills: s.kills + int(kills, 10_000) } });
  }

  count() {
    return this.qCount.get().n;
  }

  close() {
    this.db.close();
  }
}
