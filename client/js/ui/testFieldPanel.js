// client/js/ui/testFieldPanel.js
// Pantallas de las consolas de la Torre de pruebas (shared/map/flatMap.js TEST_FIELD_TERMINALS). Se abren con [E]:
//   · Ascensor: un botón por piso (y la salida a la plaza); lleva con `tp <piso>`.
//   · Consola del piso: solo los ajustes de ese piso (bots y fauna en la arena, explosiones en el barrio, entorno en el
//     pasillo de estructuras, vitrinas en su piso, suministros y cielo en el hangar...). En recepción y en el polígono,
//     los accesorios de cada arma (mira y silenciador), que se aplican al momento sin pasar por la consola.
//   · Garaje (hangar): lista de vehículos con vista previa 3D (ui/vehiclePreview.js); el elegido aparece en la zona
//     terrestre o, si vuela, en el helipuerto, mirando al circuito.
// Cada botón ejecuta una línea de consola (ui/consoleCommands.js), así la lógica y los permisos viven en un solo sitio.
// Lo que aparece sale en los sitios fijos del piso (TEST_FIELD_PADS) o en la casa elegida, no donde se mira: frente a
// la consola solo está el muro.

import { VEHICLE_TYPES } from '/shared/vehicles.js';
import { TEST_FIELD_ZONES, TEST_FIELD_FLOORS, TEST_FIELD_PADS, floorLabel } from '/shared/map/flatMap.js';

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Nombres cortos en el garaje (los demás, el `name` de shared/vehicles.js). */
const VEHICLE_LABELS = { moto: 'Moto de trocha', helicopter: 'Helicóptero', taxi_co: 'Taxi' };
const ANIMALS = [['bear', 'Oso de anteojos'], ['jaguar', 'Jaguar'], ['tapir', 'Danta'], ['capybara', 'Chigüiro'], ['condor', 'Cóndor']];
const LOOT = [
  ['ammo', 'Munición'], ['medkit', 'Botiquín'], ['bandage', 'Venda'], ['armor', 'Chaleco'], ['shield', 'Escudo'],
  ['drone_atlas', 'Dron Atlas'], ['drone_halcon', 'Dron Halcón'], ['suppressor', 'Silenciador'],
  ['sight_red_dot', 'Mira punto rojo'], ['sight_x4', 'Mira x4'], ['sight_night', 'Mira nocturna'],
  ['sniper', 'Francotirador'], ['rocket_launcher', 'RPG-7'], ['javelin', 'Javelin'], ['throwable', 'Granada']
];
const EXPLOSIONS = [
  ['granada', 'Granada'], ['aturdidora', 'Aturdidora'], ['humo', 'Humo'], ['molotov', 'Molotov'], ['tubo', 'Bomba tubo'],
  ['mochila', 'C4'], ['mina', 'Mina'], ['cohete', 'Cohete RPG'], ['misil', 'Misil de dron'], ['gbu12', 'GBU-12']
];
const FX = [['explosion', 'Explosión'], ['humo', 'Humo'], ['fuego', 'Fuego'], ['aturdidora', 'Destello'], ['impactos', 'Impactos'], ['chispas', 'Chispas']];
const TIMES = [['amanecer', 'Amanecer'], ['mediodia', 'Mediodía'], ['atardecer', 'Atardecer'], ['nublado', 'Nublado'], ['noche', 'Noche'], ['normal', 'Como en el juego']];
const FOGS = [['no', 'Sin niebla'], ['baja', 'Baja'], ['media', 'Media'], ['alta', 'Alta'], ['densa', 'Densa']];

/** Qué tiene la consola de cada piso (en este orden). */
export const CONSOLE_SECTIONS = Object.freeze({
  recepcion: ['jugador', 'dar', 'arsenal', 'accesorios', 'general'],
  tiro: ['arsenal', 'accesorios', 'munecos', 'botin', 'jugadorCorto'],
  obstaculos: ['jugador', 'dar'],
  arena: ['bots', 'fauna', 'retirarArena', 'jugadorCorto'],
  barrio: ['explosiones', 'efectos', 'retirarBarrio', 'jugadorCorto'],
  estructuras: ['hora', 'niebla', 'calidad', 'jugadorCorto'],
  vitrinas: ['vitrinas'],
  pista: ['suministros', 'cielo', 'retirarHangar', 'jugadorCorto']
});

const btn = (line, label, extra = '', pad = '') =>
  `<button type="button" class="tf-btn ${extra}" data-line="${escapeHtml(line)}"${pad ? ` data-pad="${escapeHtml(pad)}"` : ''}>${escapeHtml(label)}</button>`;
const group = (title, inner, note = '') =>
  `<section class="tf-group"><h3>${escapeHtml(title)}</h3>${note ? `<p class="tf-note">${escapeHtml(note)}</p>` : ''}<div class="tf-grid">${inner}</div></section>`;

/**
 * Accesorios del jugador para la consola: armas que admiten alguno (con la mira montada y las que puede llevar), el arma
 * en mano y el silenciador.
 * @typedef {{
 *   equipped: string,
 *   weapons: Array<{ id: string, name: string, sight: string, sights: Array<{ id: string, label: string }>, suppressible: boolean }>,
 *   suppressorOwned: boolean,
 *   suppressorOn: boolean
 * }} AttachmentState
 */

/**
 * @param {{
 *   run: (line: string, at?: { x: number, y: number, z: number } | null) => void,
 *   onClose?: (opts: { relock: boolean }) => void,
 *   openArsenal?: () => void,
 *   catalog: () => Record<string, string[]>,
 *   emotes: () => string[],
 *   showcaseList: () => Array<any>,
 *   houseTargets?: () => Array<{ label: string, x: number, y: number, z: number }>,
 *   groundY?: () => number,
 *   createPreview?: (canvas: HTMLCanvasElement) => { show: (type: string) => void, start: () => void, stop: () => void },
 *   attachments?: () => AttachmentState,
 *   setSight?: (weaponId: string, sightId: string) => void,
 *   setSuppressor?: (on: boolean) => void
 * }} deps
 */
export function createTestFieldPanel({ run, onClose, openArsenal, catalog, emotes, showcaseList, houseTargets = () => [], groundY = () => 20, createPreview, attachments, setSight, setSuppressor }) {
  const el = document.createElement('div');
  el.id = 'test-field-panel';
  el.className = 'spec-menu test-field-panel hidden';
  el.setAttribute('role', 'dialog');
  el.innerHTML = `
    <div class="tf-box">
      <header class="tf-head">
        <div>
          <div class="spec-menu-kicker alive"></div>
          <h2></h2>
        </div>
        <button type="button" class="pa-close" data-act="close" aria-label="Cerrar">✕</button>
      </header>
      <div class="tf-body"></div>
      <div class="tf-status" aria-live="polite"></div>
    </div>`;
  document.body.appendChild(el);
  const fade = document.createElement('div');
  fade.className = 'tf-elevator-fade';
  document.body.appendChild(fade);
  const kicker = el.querySelector('.spec-menu-kicker');
  const title = el.querySelector('h2');
  const body = el.querySelector('.tf-body');
  const status = el.querySelector('.tf-status');
  /** @type {{ id: string, zone: string, kind: string } | null} */
  let terminal = null;
  /** Siguiente sitio de cada fila de TEST_FIELD_PADS. */
  const padTurn = {};
  /** Casa elegida en el barrio (índice; -1 = centro del barrio). */
  let houseTarget = -1;
  // Garaje: vehículo elegido y su vista previa (el lienzo se crea una vez y se mueve a cada pantalla del garaje)
  let garageType = Object.keys(VEHICLE_TYPES)[0];
  const garageCanvas = document.createElement('canvas');
  garageCanvas.className = 'tf-garage-canvas';
  let preview = null;
  // Selección del formulario de vitrinas
  const vit = { n: 1, type: 'arma', id: '', variant: '', emote: '' };
  // Accesorios: arma elegida en la consola (al abrir, la de la mano)
  let accWeapon = '';

  function padPoint(name) {
    const pad = TEST_FIELD_PADS[name];
    if (!pad) return null;
    const i = (padTurn[name] = ((padTurn[name] ?? -1) + 1) % pad.count);
    return { x: pad.x + pad.dx * i, y: groundY(), z: pad.z + pad.dz * i };
  }

  const SECTIONS = {
    jugador: () => group('Jugador', [
      btn('dios on', 'Modo dios: sí'), btn('dios off', 'Modo dios: no'),
      btn('vida 100', 'Vida 100'), btn('vida 25', 'Vida 25'), btn('vida 500', 'Vida 500'), btn('vida 1000', 'Vida 1000')
    ].join('')),
    jugadorCorto: () => group('Jugador', [btn('dios on', 'Modo dios: sí'), btn('dios off', 'Modo dios: no'), btn('vida 100', 'Vida 100'), btn('dar todo', 'Dar todo')].join('')),
    dar: () => group('Dar', [['chaleco', 'Chaleco'], ['escudo', 'Escudo'], ['curas', 'Curas'], ['atlas', 'Dron Atlas'], ['halcon', 'Dron Halcón'], ['todo', 'Todo']]
      .map(([id, label]) => btn(`dar ${id}`, label)).join('')),
    arsenal: () => group('Armería', '<button type="button" class="tf-btn tf-primary" data-act="arsenal">Elegir arma (arsenal)</button>'),
    general: () => group('Todo el campo', [
      btn('quitar todo', 'Retirar todo lo aparecido', 'tf-danger'), btn('reiniciar', 'Rehacer el campo', 'tf-danger')
    ].join(''), 'Rehacer el campo repara las casas y vuelve a poner los vehículos y los muñecos.'),
    munecos: () => group('Muñecos', btn('munecos tiro', 'Muñecos de vuelta al polígono')),
    botin: () => group('Botín al suelo', LOOT.map(([id, label]) => btn(`aparecer botin ${id}`, label, '', 'tiro')).join(''), 'Sale en la línea de tiro, detrás de la barra.'),
    bots: () => group('Bots', [
      btn('aparecer bot', '1 bot', '', 'arena'), btn('aparecer bot 4', '4 bots', '', 'arena'), btn('aparecer bot pasivo', 'Bot quieto', '', 'arena'),
      btn('aparecer bot 4 pasivo', '4 bots quietos', '', 'arena'),
      btn('dificultad facil', 'Fácil'), btn('dificultad normal', 'Normal'), btn('dificultad dificil', 'Difícil')
    ].join(''), 'Salen en el centro de la arena.'),
    fauna: () => group('Fauna', ANIMALS.map(([id, label]) => btn(`aparecer animal ${id}`, label, '', 'arena')).join('')),
    retirarArena: () => group('Retirar', [btn('quitar bots', 'Bots'), btn('quitar fauna', 'Fauna')].join('')),
    explosiones: () => {
      const houses = houseTargets();
      if (houseTarget >= houses.length) houseTarget = -1;
      const opt = (v, label) => `<option value="${v}"${v === houseTarget ? ' selected' : ''}>${escapeHtml(label)}</option>`;
      const where = `<label class="tf-where">Dónde<select data-house>${opt(-1, 'Centro del barrio')}${houses.map((h, i) => opt(i, h.label)).join('')}</select></label>`;
      return `<section class="tf-group"><h3>Explosiones (hacen daño)</h3>${where}<div class="tf-grid">${EXPLOSIONS.map(([id, label]) => btn(`explosion ${id}`, label, 'tf-danger', 'casa')).join('')}</div></section>`;
    },
    efectos: () => group('Efectos sin daño', FX.map(([id, label]) => btn(`fx ${id}`, label, '', 'casa')).join(''), 'Solo se ven: sirven para revisar los efectos. Salen donde está elegido arriba.'),
    retirarBarrio: () => group('Retirar', [btn('quitar explosivos', 'Explosivos'), btn('reiniciar', 'Reparar las casas (rehace el campo)', 'tf-danger')].join('')),
    hora: () => group('Hora del día', TIMES.map(([id, label]) => btn(`hora ${id}`, label)).join('')),
    niebla: () => group('Niebla', FOGS.map(([id, label]) => btn(`niebla ${id}`, label)).join('')),
    calidad: () => group('Calidad gráfica', ['baja', 'media', 'alta', 'auto'].map((q) => btn(`calidad ${q}`, q)).join('')),
    suministros: () => group('Suministros', [btn('aparecer caja', 'Caja de suministros', '', 'pista'), btn('aparecer airdrop', 'Airdrop (avión)', '', 'airdrop')].join('')),
    cielo: () => group('Cielo y tormenta', [
      ...TIMES.map(([id, label]) => btn(`hora ${id}`, label)),
      btn('nubes on', 'Nubes: sí'), btn('nubes off', 'Nubes: no'), btn('niebla no', 'Sin niebla'), btn('niebla media', 'Niebla media'),
      btn('tormenta on', 'Tormenta en marcha'), btn('tormenta off', 'Sin tormenta')
    ].join('')),
    retirarHangar: () => group('Retirar', [btn('quitar vehiculos', 'Vehículos'), btn('quitar botin', 'Botín')].join('')),
    vitrinas: () => renderShowcase(),
    accesorios: () => renderAttachments()
  };

  /** Accesorios: mira de cualquier arma (aunque no esté en la mano) y silenciador. Se aplican al momento. */
  function renderAttachments() {
    const st = attachments?.();
    if (!st || !st.weapons.length) return group('Accesorios', '', 'No hay armas con accesorios.');
    if (!st.weapons.some((w) => w.id === accWeapon)) accWeapon = st.weapons.some((w) => w.id === st.equipped) ? st.equipped : st.weapons[0].id;
    const w = st.weapons.find((x) => x.id === accWeapon);
    const opt = (v, label) => `<option value="${escapeHtml(v)}"${v === accWeapon ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    const pick = `<label class="tf-where">Arma<select data-acc-weapon>${st.weapons.map((x) => opt(x.id, x.id === st.equipped ? `${x.name} (en la mano)` : x.name)).join('')}</select></label>`;
    const sightBtn = (id, label) =>
      `<button type="button" class="tf-btn${w.sight === id ? ' tf-primary' : ''}" data-acc-sight="${escapeHtml(id)}" aria-pressed="${w.sight === id}">${escapeHtml(label)}</button>`;
    const sights = w.sights.length
      ? `<h3>Mira</h3><div class="tf-grid">${sightBtn('iron', 'Sin mira')}${w.sights.map((x) => sightBtn(x.id, x.label)).join('')}</div>`
      : '<p class="tf-note">Esta arma no admite miras.</p>';
    let sup = '';
    if (w.suppressible && st.suppressorOwned) {
      const b = (on, label) => `<button type="button" class="tf-btn${st.suppressorOn === on ? ' tf-primary' : ''}" data-acc-sup="${on ? 1 : 0}" aria-pressed="${st.suppressorOn === on}">${label}</button>`;
      sup = `<h3>Silenciador</h3><div class="tf-grid">${b(true, 'Puesto')}${b(false, 'Quitado')}</div><p class="tf-note">Va a la vez en la pistola y el subfusil.</p>`;
    } else if (w.suppressible) {
      sup = '<p class="tf-note">No tienes silenciador: pídelo en «Botín al suelo» del polígono.</p>';
    }
    return `<section class="tf-group"><h3>Accesorios del arma</h3>${pick}${sights}${sup}</section>`;
  }

  function renderShowcase() {
    const cat = catalog();
    const types = Object.keys(cat);
    if (!cat[vit.type]) vit.type = types[0];
    const ids = cat[vit.type] || [];
    if (!ids.includes(vit.id)) vit.id = ids[0] || '';
    const list = showcaseList();
    const opt = (v, label, sel) => `<option value="${escapeHtml(v)}"${v === sel ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    const weaponSel = vit.type === 'personaje'
      ? `<label>Arma<select data-vit="variant">${opt('', 'Sin arma', vit.variant)}${(cat.arma || []).map((w) => opt(w, w, vit.variant)).join('')}</select></label>
         <label>Baile<select data-vit="emote">${opt('', 'Sin baile', vit.emote)}${emotes().map((e) => opt(e, e, vit.emote)).join('')}</select></label>`
      : '';
    return `
      <section class="tf-group">
        <h3>Configurar una vitrina</h3>
        <div class="tf-form">
          <label>Vitrina<select data-vit="n">${list.map((_, i) => opt(String(i + 1), String(i + 1), String(vit.n))).join('')}</select></label>
          <label>Tipo<select data-vit="type">${types.map((t) => opt(t, t, vit.type)).join('')}</select></label>
          <label>Modelo<select data-vit="id">${ids.map((id) => opt(id, id, vit.id)).join('')}</select></label>
          ${weaponSel}
          <button type="button" class="tf-btn tf-primary" data-act="vit-set">Poner</button>
          <button type="button" class="tf-btn" data-act="vit-spin">Girar / parar</button>
          <button type="button" class="tf-btn" data-act="vit-clear">Vaciar</button>
        </div>
      </section>
      <section class="tf-group">
        <h3>Vitrinas</h3>
        <ol class="tf-vit-list">${list
          .map((s, i) => `<li>${s ? escapeHtml(`${s.type} ${s.id}${s.variant ? ` (${s.variant})` : ''}${s.emote ? ` · ${s.emote}` : ''}`) : '<span class="tf-empty">vacía</span>'}</li>`)
          .join('')}</ol>
        <div class="tf-grid">${btn('vitrina quitar todas', 'Vaciar todas', 'tf-danger')}</div>
      </section>`;
  }

  const isAir = (type) => Boolean(VEHICLE_TYPES[type]?.flight);

  function renderGarage() {
    const types = Object.keys(VEHICLE_TYPES);
    if (!types.includes(garageType)) garageType = types[0];
    const cards = types
      .map((t) => {
        const air = isAir(t);
        return `<button type="button" class="tf-veh${t === garageType ? ' active' : ''}" data-veh="${escapeHtml(t)}">
          <span class="tf-veh-name">${escapeHtml(VEHICLE_LABELS[t] || VEHICLE_TYPES[t].name || t)}</span>
          <span class="tf-veh-tag ${air ? 'air' : 'ground'}">${air ? 'Aéreo' : 'Terrestre'}</span>
        </button>`;
      })
      .join('');
    const v = VEHICLE_TYPES[garageType];
    const air = isAir(garageType);
    const seats = v.seats?.length || 1;
    return `
      <div class="tf-garage">
        <div class="tf-garage-list">${cards}</div>
        <div class="tf-garage-view">
          <div class="tf-garage-stage"></div>
          <h3 class="tf-garage-title">${escapeHtml(v.name || garageType)}</h3>
          <p class="tf-note">${seats} asiento${seats === 1 ? '' : 's'} · ${air ? 'aéreo: sale en el helipuerto' : 'terrestre: sale en la zona terrestre'}, mirando al circuito.</p>
          <button type="button" class="tf-btn tf-primary tf-garage-go" data-act="veh-spawn">Aparecer en ${air ? 'el helipuerto' : 'la zona terrestre'}</button>
        </div>
      </div>
      ${group('Retirar', btn('quitar vehiculos', 'Todos los vehículos', 'tf-danger'))}`;
  }

  function mountPreview() {
    const stage = body.querySelector('.tf-garage-stage');
    if (!stage || !createPreview) return;
    stage.appendChild(garageCanvas);
    preview ||= createPreview(garageCanvas);
    preview.show(garageType);
    preview.start();
  }

  function renderElevator() {
    const here = terminal?.zone;
    const floors = [...TEST_FIELD_FLOORS].reverse(); // el piso más alto arriba, como en un ascensor
    const buttons = floors.map((key) => {
      const z = TEST_FIELD_ZONES[key];
      const cur = key === here;
      return `<button type="button" class="tf-floor${cur ? ' current' : ''}" data-floor="${escapeHtml(key)}"${cur ? ' disabled' : ''}>
        <span class="tf-floor-n">${escapeHtml(z.floor === 0 ? 'PB' : String(z.floor))}</span><span class="tf-floor-name">${escapeHtml(z.name)}</span>${cur ? '<span class="tf-floor-here">Estás aquí</span>' : ''}
      </button>`;
    });
    buttons.push('<button type="button" class="tf-floor tf-floor-exit" data-floor="entrada"><span class="tf-floor-n">↧</span><span class="tf-floor-name">Salir a la plaza</span></button>');
    return `<div class="tf-floors">${buttons.join('')}</div>`;
  }

  function render() {
    if (!terminal) return;
    preview?.stop();
    const zone = TEST_FIELD_ZONES[terminal.zone];
    if (terminal.kind === 'garage') {
      kicker.textContent = `Garaje · ${floorLabel(terminal.zone)}`;
      title.textContent = 'Elegir vehículo';
      el.setAttribute('aria-label', 'Garaje');
      body.innerHTML = renderGarage();
      mountPreview();
      return;
    }
    if (terminal.kind === 'elevator') {
      kicker.textContent = 'Ascensor';
      title.textContent = `${floorLabel(terminal.zone)} · ${zone?.name || ''}`;
      el.setAttribute('aria-label', 'Ascensor');
      body.innerHTML = renderElevator();
      return;
    }
    kicker.textContent = `Consola · ${floorLabel(terminal.zone)}`;
    title.textContent = zone?.name || 'Consola';
    el.setAttribute('aria-label', `Consola: ${zone?.name || ''}`);
    body.innerHTML = (CONSOLE_SECTIONS[terminal.zone] || []).map((k) => SECTIONS[k]?.() || '').join('');
  }

  /** Punto donde sale lo que pide el botón: el sitio fijo del piso o la casa elegida. */
  function targetFor(pad) {
    if (pad === 'casa') {
      const h = houseTargets()[houseTarget];
      return h ? { x: h.x, y: h.y, z: h.z } : padPoint('barrio');
    }
    return pad ? padPoint(pad) : null;
  }

  function exec(line, at = null) {
    setStatus(`> ${line}`);
    run(line, at);
    if (terminal?.zone === 'vitrinas') render();
  }

  function travel(key) {
    run(`tp ${key}`);
    close();
    // Las puertas se cierran y se abren: un fundido corto
    fade.classList.remove('run');
    void fade.offsetWidth;
    fade.classList.add('run');
  }

  el.addEventListener('click', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    if (target === el || target.closest('[data-act="close"]')) {
      close();
      return;
    }
    const floor = target.closest('[data-floor]')?.dataset.floor;
    if (floor) {
      travel(floor);
      return;
    }
    const veh = target.closest('[data-veh]')?.dataset.veh;
    if (veh) {
      garageType = veh;
      render();
      return;
    }
    const accSight = target.closest('[data-acc-sight]')?.dataset.accSight;
    if (accSight) {
      setSight?.(accWeapon, accSight);
      render();
      return;
    }
    const accSup = target.closest('[data-acc-sup]')?.dataset.accSup;
    if (accSup !== undefined) {
      setSuppressor?.(accSup === '1');
      render();
      return;
    }
    const act = target.closest('[data-act]')?.dataset.act;
    if (act === 'veh-spawn') {
      // Rumbo 180°: hacia -z, el circuito
      exec(`aparecer vehiculo ${garageType} 180`, padPoint(isAir(garageType) ? 'helipuerto' : 'terrestre'));
      close();
      return;
    }
    if (act === 'arsenal') {
      close({ relock: false });
      openArsenal?.();
      return;
    }
    if (act === 'vit-set') {
      const extra = vit.type === 'personaje' ? ` ${vit.variant || 'fists'}${vit.emote ? ` ${vit.emote}` : ''}` : '';
      exec(`vitrina ${vit.n} ${vit.type} ${vit.id}${extra}`);
      return;
    }
    if (act === 'vit-spin') { exec(`vitrina ${vit.n} giro`); return; }
    if (act === 'vit-clear') { exec(`vitrina ${vit.n} quitar`); return; }
    const b = target.closest('[data-line]');
    if (b) exec(b.dataset.line, targetFor(b.dataset.pad));
  });
  el.addEventListener('change', (e) => {
    const sel = /** @type {HTMLSelectElement} */ (e.target);
    if (sel.dataset?.house !== undefined) {
      houseTarget = Number(sel.value);
      return;
    }
    if (sel.dataset?.accWeapon !== undefined) {
      accWeapon = sel.value;
      render();
      return;
    }
    const key = sel.dataset?.vit;
    if (!key) return;
    vit[key] = key === 'n' ? Number(sel.value) : sel.value;
    if (key === 'type') { vit.id = ''; vit.variant = ''; vit.emote = ''; }
    if (key === 'n') {
      const cur = showcaseList()[vit.n - 1];
      if (cur) Object.assign(vit, { type: cur.type, id: cur.id, variant: cur.variant || '', emote: cur.emote || '' });
    }
    render();
  });

  /** Abre la pantalla de una consola (o del ascensor) de TEST_FIELD_TERMINALS. */
  function open(t) {
    if (!t) return;
    terminal = t;
    accWeapon = attachments?.().equipped || ''; // al abrir, el arma en mano
    render();
    setStatus('');
    el.classList.toggle('tf-elevator', t.kind === 'elevator');
    el.classList.toggle('tf-garage-mode', t.kind === 'garage');
    el.classList.remove('hidden');
  }
  function close({ relock = true } = {}) {
    if (el.classList.contains('hidden')) return;
    el.classList.add('hidden');
    preview?.stop();
    terminal = null;
    onClose?.({ relock });
  }
  /** Respuesta del comando (del servidor o de la consola local) en la línea de estado. */
  function setStatus(text, ok = true) {
    status.textContent = text;
    status.classList.toggle('tf-status-error', !ok);
  }
  return { open, close, setStatus, isOpen: () => !el.classList.contains('hidden'), current: () => terminal };
}
