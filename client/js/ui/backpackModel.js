// client/js/ui/backpackModel.js
// Qué muestra la mochila (ui/backpackPanel.js): todo lo que lleva el jugador, por grupos. Aquí no hay pantalla, solo
// la lista; el panel la dibuja y main.js hace lo que pide cada `action`.
//
// Cada objeto: { id, icon, label, detail, count, color?, active?, empty?, action? }
//   - active: el que está en la mano (arma) o elegido (arrojadiza, bebida)
//   - empty: no lleva ninguno (se dibuja apagado y no se puede tocar)
//   - action: lo que pasa al tocarlo; sin `action`, solo informa
import { WEAPONS, EXPLOSIVES, THROWABLE_WEAPON_ID, LOOT_TYPES, healDurationMs } from '../../../shared/config.js';
import { getWeaponVariant, WEAPON_VARIANTS } from '../../../shared/weaponVariants.js';
import { MELEE_HANDS } from '../../../shared/melee.js';
import { SIGHTS } from '../../../shared/sights.js';
import { ARMOR_MAX } from '../../../shared/armor.js';
import { SHIELD_MAX } from '../../../shared/shield.js';
import { DRONE_TYPES } from '../../../shared/drones.js';
import { DRINKS, drinkToTake, carriedDrinks } from '../../../shared/drinks.js';
import { ONE_HAND_WEAPON_IDS, TWO_HAND_WEAPON_IDS, primaryInSlot } from '../../../shared/weaponGroups.js';

const cleanLabel = (s) => String(s || '').replace(/\s*\((v2|época)\)$/i, '');

/** Nombre del arma de una ranura: el arma blanca dice cuál es (o «Puños»); las demás, su nombre. */
function weaponLabel(id, skins) {
  if (id === 'fists') {
    if (skins?.fists === MELEE_HANDS) return 'Puños';
    const v = getWeaponVariant('fists', skins?.fists);
    if (v) return cleanLabel(v.label);
  }
  return WEAPONS[id]?.name || id;
}

/**
 * @typedef {{ id: string, icon: string, label: string, detail?: string, count?: string, color?: string, active?: boolean,
 *   empty?: boolean, action?: { type: string, id?: string } }} BackpackItem
 * @typedef {{ id: string, title: string, items: BackpackItem[] }} BackpackGroup
 */

/**
 * Los grupos de la mochila para un jugador.
 * @param {any} p el jugador local (controller.js): armas, munición, curas, bebidas, protección y accesorios
 * @param {{ items?: Record<string, number>, active?: Record<string, any> } | null} [drones] droneControl
 * @returns {BackpackGroup[]}
 */
export function buildBackpack(p, drones = null) {
  const skins = p.weaponSkins || {};
  const weapons = p.weapons || {};

  // ---- Armas: la blanca y cada arma de fuego que lleva, en el orden de las ranuras
  /** @type {BackpackItem[]} */
  const guns = [];
  const ids = Object.keys(weapons)
    .filter((id) => id !== THROWABLE_WEAPON_ID && WEAPONS[id] && (id === 'fists' || weapons[id]?.unlocked))
    .sort((a, b) => (WEAPONS[a].slot || 0) - (WEAPONS[b].slot || 0));
  if (!ids.includes('fists')) ids.unshift('fists');
  for (const id of ids) {
    const spec = WEAPONS[id];
    const st = weapons[id] || {};
    const melee = id === 'fists';
    const reserve = spec?.ownReserve ? st.reserve || 0 : p.reserveAmmo || 0;
    guns.push({
      id,
      icon: melee ? 'sword' : 'crosshair',
      label: weaponLabel(id, skins),
      detail: melee ? 'Cuerpo a cuerpo' : spec?.ownReserve ? 'Munición propia' : '',
      count: melee ? '' : `${st.mag ?? 0} / ${reserve}`,
      active: p.equipped === id,
      action: { type: 'weapon', id }
    });
  }
  guns.push({
    id: 'ammo',
    icon: 'package',
    label: 'Munición de reserva',
    detail: 'Sirve a todas las armas de fuego',
    count: String(p.reserveAmmo || 0),
    empty: !(p.reserveAmmo > 0)
  });

  // ---- Arrojadizas: solo las que lleva; la elegida es la que sale con G
  /** @type {BackpackItem[]} */
  const bombs = [];
  for (const v of WEAPON_VARIANTS.throwable) {
    const n = p.throwables?.[v.id] || 0;
    if (!(n > 0)) continue;
    bombs.push({
      id: v.id,
      icon: EXPLOSIVES[v.id]?.kind === 'fire' ? 'flame' : 'bomb',
      label: cleanLabel(v.label),
      count: `${n} / ${EXPLOSIVES[v.id]?.maxCarry ?? n}`,
      active: skins[THROWABLE_WEAPON_ID] === v.id,
      action: { type: 'throwable', id: v.id }
    });
  }
  if (bombs.length === 0) bombs.push({ id: 'none', icon: 'bomb', label: 'Ninguna', detail: 'Granadas, molotov, C4, minas…', empty: true });

  // ---- Curas y bebidas
  const selDrink = drinkToTake(p.drinks, p.drinkSel);
  /** @type {BackpackItem[]} */
  const heal = [
    { id: 'medkit', icon: 'briefcase-medical', label: 'Botiquín', detail: 'Cura 50 de vida', count: String(p.medkits || 0), color: '#fda4af', empty: !(p.medkits > 0), action: { type: 'heal', id: 'medkit' } },
    { id: 'bandage', icon: 'bandage', label: 'Venda', detail: 'Cura 20 de vida', count: String(p.bandages || 0), color: '#fde68a', empty: !(p.bandages > 0), action: { type: 'heal', id: 'bandage' } }
  ];
  for (const d of Object.values(DRINKS)) {
    const has = Array.isArray(p.drinks) && p.drinks.includes(d.id);
    heal.push({
      id: d.id,
      icon: 'cup-soda',
      label: d.label,
      detail: `${d.hint} · ${Math.round(d.durationMs / 1000)} s`,
      count: has ? '1' : '0',
      color: d.color,
      active: has && selDrink === d.id,
      empty: !has,
      action: { type: 'drink', id: d.id }
    });
  }

  // ---- Protección y equipo: chaleco, escudo, drones y accesorios
  const armor = Math.max(0, Math.ceil(p.armor || 0));
  const shield = Math.max(0, Math.ceil(p.shield || 0));
  /** @type {BackpackItem[]} */
  const gear = [
    { id: 'armor', icon: 'shield', label: 'Chaleco', detail: 'Cubre las balas al cuerpo', count: `${armor} / ${ARMOR_MAX}`, empty: armor <= 0 },
    { id: 'shield', icon: 'shield-check', label: 'Escudo', detail: 'Al frente con pistola o machete', count: `${shield} / ${SHIELD_MAX}`, empty: shield <= 0 }
  ];
  for (const type of Object.keys(DRONE_TYPES)) {
    const live = Boolean(drones?.active?.[type]);
    const n = Math.max(0, drones?.items?.[type] || 0);
    gear.push({
      id: `drone_${type}`,
      icon: type === 'halcon' ? 'plane' : 'drone',
      label: DRONE_TYPES[type].name,
      detail: live ? 'En el aire' : '',
      count: live ? 'volando' : String(n),
      color: '#7dd3fc',
      active: live,
      empty: !live && n <= 0
    });
  }
  for (const id of Object.keys(p.sights || {})) {
    if (!p.sights[id] || !SIGHTS[id] || id === 'iron' || SIGHTS[id].factory) continue;
    gear.push({ id: `sight_${id}`, icon: 'focus', label: SIGHTS[id].short || SIGHTS[id].label || id, detail: 'Mira: se monta sola en el arma que la admite' });
  }
  if (p.suppressorOwned) gear.push({ id: 'suppressor', icon: 'volume-x', label: 'Silenciador', detail: 'Para las armas con rosca' });

  return [
    { id: 'weapons', title: 'Armas y munición', items: guns },
    { id: 'throwables', title: 'Arrojadizas', items: bombs },
    { id: 'heal', title: 'Curas y bebidas', items: heal },
    { id: 'gear', title: 'Protección y equipo', items: gear }
  ];
}

// ==================== Rueda del inventario ====================
// Ocho sectores (teclas 1–8); cada uno lleva una o más opciones y la rueda del ratón pasa de una a otra. El centro
// de la rueda muestra la opción apuntada: nombre, cantidad y `detail` (qué hace: daño, curación, efecto).

/** Texto de un número con coma decimal y sin ceros de sobra (6.5 → «6,5»). */
const num = (n, decimals = 1) => String(Math.round(n * 10 ** decimals) / 10 ** decimals).replace('.', ',');
const secs = (ms) => `${num(ms / 1000)} s`;

/** Qué hace un arma: daño por golpe o por bala (por perdigón en las escopetas), a la cabeza y cargador. */
function weaponDetail(id) {
  const w = WEAPONS[id];
  if (!w) return '';
  if (id === 'fists') return `${w.damage} de daño por golpe · cabeza ×${num(w.headshotMult || 1, 2)}`;
  if (w.projectile) {
    const ex = EXPLOSIVES[w.projectile];
    return ex ? `Explota: hasta ${ex.damage} de daño en ${num(ex.radius)} m` : 'Lanza un proyectil que explota';
  }
  const shot = (w.pellets || 1) > 1 ? `${w.pellets} perdigones de ${w.damage}` : `${w.damage} de daño por bala`;
  return `${shot} · cabeza ×${num(w.headshotMult || 1, 2)} · cargador de ${w.magSize}`;
}

/** Qué hace una arrojadiza (EXPLOSIVES, shared/config.js). */
function explosiveDetail(id) {
  const e = EXPLOSIVES[id];
  if (!e) return '';
  if (e.kind === 'stun') return `Aturde ${secs(e.stunMs)} a quien esté a ${num(e.radius)} m · no hace daño`;
  if (e.kind === 'smoke') return `Humo de ${num(e.radius)} m durante ${secs(e.durationMs)} · tapa la vista`;
  if (e.kind === 'fire') return `Fuego de ${num(e.radius)} m: ${e.dps} de daño por segundo durante ${secs(e.durationMs)}`;
  if (e.kind === 'mine') return `Se planta: hasta ${e.damage} de daño a quien cruce su sensor`;
  if (e.remote) return `Se pega y la detonas tú: hasta ${e.damage} de daño en ${num(e.radius)} m`;
  return `Explota a los ${secs(e.fuseMs)}: hasta ${e.damage} de daño en ${num(e.radius)} m`;
}

const DRONE_DETAIL = {
  atlas: (t) => `Lo manejas tú y lo estrellas: ${t.crashBlast?.damage ?? 70} de daño en ${num(t.crashBlast?.radius ?? 3)} m`,
  halcon: () => 'Avión con misiles guiados, bombas y torreta .50'
};

/**
 * @typedef {{ id: string, label: string, count?: string, detail: string, use: string, color?: string,
 *   action?: { type: string, id?: string } }} WheelOption
 * @typedef {{ id: string, key: number, title: string, icon: string, options: WheelOption[], index: number, emptyText: string }} WheelSector
 */

/**
 * Los ocho sectores de la rueda. `index` es la opción con que abre cada uno (el arma en la mano, lo elegido).
 * Un sector sin opciones se dibuja apagado con su `emptyText`.
 * @param {any} p el jugador local
 * @param {{ items?: Record<string, number>, active?: Record<string, any> } | null} [drones]
 * @returns {WheelSector[]}
 */
export function buildWheel(p, drones = null) {
  const skins = p.weaponSkins || {};
  const weapons = p.weapons || {};
  const ammo = (id) => {
    const st = weapons[id] || {};
    return `${st.mag ?? 0} / ${WEAPONS[id]?.ownReserve ? st.reserve || 0 : p.reserveAmmo || 0}`;
  };
  /** @returns {WheelOption} */
  const gun = (id) => ({ id, label: weaponLabel(id, skins), count: ammo(id), detail: weaponDetail(id), use: 'Sacarla', action: { type: 'weapon', id } });
  const owned = (ids) => ids.filter((id) => weapons[id]?.unlocked);
  const at = (opts, id) => Math.max(0, opts.findIndex((o) => o.id === id));

  const hands = skins.fists === MELEE_HANDS;
  /** @type {WheelOption[]} */
  const melee = [{
    id: 'fists', label: weaponLabel('fists', skins),
    detail: hands ? 'Golpes a puño limpio' : weaponDetail('fists'),
    use: 'Sacarlo', action: { type: 'weapon', id: 'fists' }
  }];

  const oneHand = owned(ONE_HAND_WEAPON_IDS).map(gun);
  // Las dos principales, en el orden en que se recogieron (teclas 3 y 4). En Práctica se llevan todas: el sector 3
  // las recorre con la rueda del ratón y el 4 queda con las mismas
  const twoHandAll = owned(TWO_HAND_WEAPON_IDS).map(gun);
  const slot = (i) => {
    if (p.fullArsenal) return twoHandAll;
    const id = primaryInSlot(p, i);
    return id ? [gun(id)] : [];
  };
  const primaryA = slot(0);
  const primaryB = slot(1);

  /** @type {WheelOption[]} */
  const bombs = [];
  for (const v of WEAPON_VARIANTS.throwable) {
    const n = p.throwables?.[v.id] || 0;
    if (n > 0) bombs.push({ id: v.id, label: cleanLabel(v.label), count: `${n} / ${EXPLOSIVES[v.id]?.maxCarry ?? n}`, detail: explosiveDetail(v.id), use: 'Sacarla (G la lanza)', action: { type: 'throwable', id: v.id } });
  }

  /** @type {WheelOption[]} */
  const heal = [];
  for (const [id, label, color] of [['medkit', 'Botiquín', '#fda4af'], ['bandage', 'Venda', '#fde68a']]) {
    const n = (id === 'medkit' ? p.medkits : p.bandages) || 0;
    if (n > 0) heal.push({ id, label, count: String(n), color, detail: `Cura ${LOOT_TYPES[id]?.heal ?? 0} de vida en ${secs(healDurationMs(id))}`, use: 'Usarla ahora', action: { type: 'heal', id } });
  }

  /** @type {WheelOption[]} */
  const drinks = carriedDrinks(p.drinks).map((id) => {
    const d = DRINKS[id];
    const what = d.effect === 'regen' ? `Cura ${d.hpPerSec} de vida por segundo` : d.effect === 'resist' ? `Recibes ${Math.round((1 - d.damageMult) * 100)} % menos daño` : d.hint;
    return { id, label: d.label, count: '1', color: d.color, detail: `${what} durante ${secs(d.durationMs)}`, use: 'Dejarla elegida (L la toma)', action: { type: 'drink', id } };
  });

  /** @type {WheelOption[]} */
  const dr = [];
  for (const type of Object.keys(DRONE_TYPES)) {
    const live = Boolean(drones?.active?.[type]);
    const n = Math.max(0, drones?.items?.[type] || 0);
    if (!live && n <= 0) continue;
    dr.push({ id: type, label: DRONE_TYPES[type].name, count: live ? 'volando' : String(n), color: '#7dd3fc', detail: DRONE_DETAIL[type]?.(DRONE_TYPES[type]) || '', use: live ? 'Ir a su cámara' : 'Lanzarlo', action: { type: 'drone', id: type } });
  }

  const eq = p.equipped;
  return [
    { id: 'melee', key: 1, title: 'Mano', icon: 'sword', options: melee, index: 0, emptyText: '' },
    { id: 'oneHand', key: 2, title: 'Secundaria', icon: 'crosshair', options: oneHand, index: at(oneHand, eq), emptyText: 'Sin pistola ni revólver' },
    { id: 'primaryA', key: 3, title: 'Principal 1', icon: 'crosshair', options: primaryA, index: at(primaryA, eq), emptyText: 'Sin arma principal' },
    { id: 'primaryB', key: 4, title: 'Principal 2', icon: 'crosshair', options: primaryB, index: at(primaryB, eq), emptyText: 'Sin segunda arma principal' },
    { id: 'throwables', key: 5, title: 'Arrojadizas', icon: 'bomb', options: bombs, index: at(bombs, skins[THROWABLE_WEAPON_ID]), emptyText: 'Sin granadas ni bombas' },
    { id: 'heal', key: 6, title: 'Curas', icon: 'briefcase-medical', options: heal, index: 0, emptyText: 'Sin botiquín ni vendas' },
    { id: 'drinks', key: 7, title: 'Bebidas', icon: 'cup-soda', options: drinks, index: at(drinks, drinkToTake(p.drinks, p.drinkSel)), emptyText: 'Sin bebidas' },
    { id: 'drones', key: 8, title: 'Drones', icon: 'drone', options: dr, index: 0, emptyText: 'Sin drones' }
  ];
}

/**
 * Línea de abajo de la rueda: lo que se lleva y no se elige (munición de reserva, protección y accesorios).
 * @param {any} p
 * @returns {string}
 */
export function wheelFootnote(p) {
  const parts = [`Munición de reserva ${p.reserveAmmo || 0}`, `Chaleco ${Math.max(0, Math.ceil(p.armor || 0))} / ${ARMOR_MAX}`];
  if (p.shield > 0) parts.push(`Escudo ${Math.ceil(p.shield)} / ${SHIELD_MAX}`);
  const sights = Object.keys(p.sights || {}).filter((id) => p.sights[id] && SIGHTS[id] && id !== 'iron' && !SIGHTS[id].factory);
  if (sights.length) parts.push(`Miras: ${sights.map((id) => SIGHTS[id].short || id).join(', ')}`);
  if (p.suppressorOwned) parts.push('Silenciador');
  return parts.join(' · ');
}

/**
 * Sector al que apunta el ratón: 0 arriba y los demás en el sentido del reloj; -1 dentro del centro (`dead`).
 * @param {number} dx hacia la derecha desde el centro
 * @param {number} dy hacia abajo desde el centro
 * @param {number} count sectores de la rueda
 * @param {number} dead radio del centro, en las mismas unidades
 */
export function wheelSectorAt(dx, dy, count, dead) {
  if (Math.hypot(dx, dy) < dead) return -1;
  const turn = (Math.atan2(dx, -dy) / (Math.PI * 2) + 1) % 1; // 0 arriba, crece en el sentido del reloj
  return Math.floor(turn * count + 0.5) % count;
}
