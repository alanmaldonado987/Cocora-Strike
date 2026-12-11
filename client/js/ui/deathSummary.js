// client/js/ui/deathSummary.js
// Resumen de muerte: quién te eliminó, con qué, a qué distancia, el daño que recibiste, el que le hiciste y la vida con
// la que quedó. Se arma solo en el cliente con los avisos de daño (player_damaged) de los últimos segundos. El panel va
// a un lado para no tapar la repetición (killcam.js) y se quita solo.

import { WEAPONS } from '../../../shared/config.js';

/** Solo cuenta el daño de este tiempo antes de morir (ms). */
export const DAMAGE_WINDOW_MS = 30000;
const PANEL_LIFE_MS = 14000;

const SOURCE_LABELS = {
  explosion: 'Explosión',
  fire: 'Fuego',
  drone: 'Dron',
  runover: 'Atropello',
  vehicle: 'Explosión del vehículo',
  storm: 'La tormenta',
  fall: 'Caída',
  drown: 'Ahogamiento',
  bear: 'Oso de Anteojos',
  jaguar: 'Jaguar'
};

/** Nombre visible del arma o de la causa del daño. */
export function damageSourceLabel(source) {
  return WEAPONS[source]?.name || SOURCE_LABELS[source] || 'Desconocido';
}

/** Daño de un aviso: lo que bajó de vida (sin pasarse de la que quedaba) más lo que absorbió el blindaje. */
function damageOf(data, hpBefore) {
  const hp = Number.isFinite(hpBefore) ? Math.min(data.damage || 0, Math.max(0, hpBefore)) : data.damage || 0;
  return hp + (data.armorDamage || 0);
}

const total = (list) => ({ damage: Math.round(list.reduce((sum, e) => sum + e.damage, 0)), hits: list.length });

/** Registro del daño recibido y hecho por el jugador local. */
export function createDamageLog({ windowMs = DAMAGE_WINDOW_MS } = {}) {
  let received = [];
  let dealt = [];
  const recent = (list, now) => list.filter((e) => now - e.t <= windowMs);

  return {
    /** Un golpe que recibiste. hpBefore: tu vida justo antes. */
    addReceived(data, hpBefore, now) {
      received = recent(received, now);
      received.push({
        attackerId: data.attackerId || null,
        source: data.source,
        damage: damageOf(data, hpBefore),
        headshot: Boolean(data.isHeadshot),
        t: now
      });
    },
    /** Un golpe tuyo a otro. hpBefore: la vida que tenía. */
    addDealt(data, hpBefore, now) {
      dealt = recent(dealt, now);
      dealt.push({ targetId: data.targetId, damage: damageOf(data, hpBefore), t: now });
    },
    clear() {
      received = [];
      dealt = [];
    },
    /**
     * Resumen de tu muerte.
     * @param {{ selfId: string, killerId: string | null, killerName: string, reason: string, now: number,
     *   selfPos?: {x:number,y:number,z:number}, killer?: {x?:number,y?:number,z?:number,hp?:number,alive?:boolean} | null,
     *   nameOf?: (id: string) => string | undefined }} o
     */
    summarize({ selfId, killerId, killerName, reason, now, selfPos, killer = null, nameOf = () => undefined }) {
      const hits = recent(received, now);
      const byPlayer = Boolean(killerId) && killerId !== selfId;
      const isFromKiller = (e) => (byPlayer ? e.attackerId === killerId : !e.attackerId && e.source === reason);

      // Los demás que te pegaron, juntando los golpes de cada uno
      const others = new Map();
      for (const e of hits) {
        if (isFromKiller(e)) continue;
        const self = e.attackerId === selfId;
        const key = e.attackerId && !self ? e.attackerId : e.source;
        const label = e.attackerId && !self ? nameOf(e.attackerId) || 'Otro jugador' : damageSourceLabel(e.source);
        const row = others.get(key) || { label, damage: 0 };
        row.damage += e.damage;
        others.set(key, row);
      }

      let distance = null;
      if (byPlayer && selfPos && Number.isFinite(killer?.x) && Number.isFinite(killer?.z)) {
        distance = Math.round(Math.hypot(killer.x - selfPos.x, (killer.y ?? selfPos.y) - selfPos.y, killer.z - selfPos.z));
      }
      const fromKiller = hits.filter(isFromKiller);

      return {
        killerName: killerName || 'Desconocido',
        cause: damageSourceLabel(reason),
        headshot: Boolean(fromKiller.at(-1)?.headshot),
        distance,
        received: total(fromKiller),
        others: [...others.values()]
          .map((r) => ({ label: r.label, damage: Math.round(r.damage) }))
          .filter((r) => r.damage > 0)
          .sort((a, b) => b.damage - a.damage)
          .slice(0, 3),
        dealt: byPlayer ? total(recent(dealt, now).filter((e) => e.targetId === killerId)) : null,
        killerHp: byPlayer && killer?.alive !== false && Number.isFinite(killer?.hp) ? Math.max(0, Math.round(killer.hp)) : null
      };
    }
  };
}

const CSS = `
#death-summary { position: fixed; right: 22px; top: 50%; width: 280px; z-index: 46; pointer-events: none;
  padding: 14px 16px; box-sizing: border-box; background: rgba(20, 20, 24, .88); border-left: 4px solid #fcd116;
  border-radius: 6px; color: #e5e7eb; font: 600 13px/1.35 system-ui, sans-serif; opacity: 0; visibility: hidden;
  transform: translate(14px, -50%); transition: opacity .3s, transform .3s, visibility .3s; }
#death-summary.on { opacity: 1; visibility: visible; transform: translate(0, -50%); }
#death-summary .ds-title { font-size: 11px; letter-spacing: .28em; color: #fecaca; }
#death-summary .ds-name { font-size: 20px; font-weight: 900; color: #fff; text-transform: uppercase;
  overflow-wrap: anywhere; margin: 2px 0 10px; }
#death-summary .ds-row { display: flex; justify-content: space-between; gap: 12px; padding: 4px 0;
  border-top: 1px solid rgba(255, 255, 255, .1); }
#death-summary .ds-row span:last-child { color: #fff; text-align: right; }
#death-summary .ds-row.sub { color: #9ca3af; font-size: 12px; }
@media (max-width: 760px) { #death-summary { width: 210px; right: 8px; font-size: 12px; } }
`;

const hitsText = ({ damage, hits }) => (hits ? `${damage} en ${hits} ${hits === 1 ? 'impacto' : 'impactos'}` : '0');

/** Filas [etiqueta, valor, secundaria] del panel. */
export function deathSummaryRows(s) {
  const rows = [['Causa', s.headshot ? `${s.cause} · a la cabeza` : s.cause]];
  if (s.distance !== null) rows.push(['Distancia', `${s.distance} m`]);
  rows.push(['Daño recibido', hitsText(s.received)]);
  if (s.dealt) rows.push(['Daño que le hiciste', hitsText(s.dealt)]);
  if (s.killerHp !== null) rows.push(['Vida que le quedó', `${s.killerHp} HP`]);
  for (const o of s.others) rows.push([`También: ${o.label}`, String(o.damage), true]);
  return rows;
}

/** Panel en pantalla (los nombres van como texto, nunca como HTML). */
export function createDeathSummaryPanel({ parent = document.body } = {}) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'death-summary';
  parent.appendChild(root);
  let timer = null;

  const el = (className, text, tag = 'div') => {
    const e = document.createElement(tag);
    e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  function hide() {
    clearTimeout(timer);
    root.classList.remove('on');
  }

  return {
    show(summary) {
      clearTimeout(timer);
      root.replaceChildren(el('ds-title', 'TE ELIMINÓ'), el('ds-name', summary.killerName));
      for (const [label, value, sub] of deathSummaryRows(summary)) {
        const row = el(sub ? 'ds-row sub' : 'ds-row');
        row.append(el('', label, 'span'), el('', value, 'span'));
        root.appendChild(row);
      }
      root.classList.add('on');
      timer = setTimeout(hide, PANEL_LIFE_MS);
    },
    hide
  };
}
