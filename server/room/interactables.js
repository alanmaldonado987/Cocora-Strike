// server/room/interactables.js
// Puertas y ventanas del mapa: estado, interacción, daño y serialización.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import {
  BOT_AI_CONFIG,
  GAME_PHASE,
  PLAYER_STATE,
  isMaleconMapId,
  getFerrisCabinPose,
  ferrisCabinBoardable,
  ferrisDoorInReach,
  ferrisLocalToWorld,
  ferrisRiderWorld,
  ferrisWorldToLocal,
  FERRIS_PLATFORM,
  startFerrisEnter,
  startFerrisExit,
  FERRIS_RIDE,
  stepCarouselRider,
  sanitizeTimeOfDay
} from '../../shared/mapData.js';
import { S2C } from '../../shared/protocol.js';
import { commandBascule, nearBasculeCabin } from '../../shared/map/maleconSouthLayout.js';
import { litWindowIds } from '../../shared/map/destructibleHouses.js';

/** Cada cuánto (s) se repite el reloj de atracciones: con alguien en la rueda y sin nadie (los clientes no se desfasan). */
const RIDE_SYNC_SEC = 2;
const IDLE_SYNC_SEC = 5;

/** Puesto libre (0 o 1) de una cabina de la Luna del Río, o -1 si va llena. */
function freeFerrisSlot(players, cabinIndex) {
  const taken = new Set();
  for (const pl of players.values()) {
    const r = pl.ridingAttraction;
    if (r?.type === 'ferris' && r.cabinIndex === cabinIndex) taken.add(r.slot || 0);
  }
  for (let i = 0; i < FERRIS_RIDE.seats; i++) if (!taken.has(i)) return i;
  return -1;
}

/** ¿Cabina abajo? Con un margen de 0,6 s por el desfase del reloj del cliente, que ya mostró el aviso. */
const cabinDown = (ferris, idx, clock) => [0, 0.6, -0.6].some((d) => ferrisCabinBoardable(ferris, idx, clock + d));

const r3 = (v) => Number((v || 0).toFixed(3));

/** Lo que ven los clientes de quien va montado (la rueda: también el tramo y su lugar en la cabina, ferrisRide.js). */
function serializeRide(r) {
  const out = { type: r.type, cabinIndex: r.cabinIndex || 1 };
  if (r.type !== 'ferris') return out;
  return Object.assign(out, {
    slot: r.slot || 0, phase: r.phase, since: r3(r.since), walk: r3(r.walk), wx: r3(r.wx), wy: r3(r.wy), wz: r3(r.wz),
    gy: r3(r.gy), lx: r3(r.lx), lz: r3(r.lz), seated: Boolean(r.seated)
  });
}

/** Altura del suelo pisable en (x, z) por debajo de `fromY` (suelo del terreno si no hay piso). */
function groundUnder(map, x, z, fromY) {
  const g = map.getGroundHeightAt?.(x, z, fromY);
  return Number.isFinite(g) ? g : (map.getTerrainHeightAt?.(x, z) ?? 0);
}
import { FRUIT_TREE, isFruitTree, fruitReachable } from '../../shared/fruitTrees.js';
import {
  distanceToCell,
  findUnsupportedCells,
  markCellsDestroyed
} from '../../shared/map/destructibleHouses.js';

const _doorSpatialQueryBuf = [];
/** Distancia (m, del centro del cuerpo a la hoja) a la que una puerta cede a quien llega corriendo. */
const KICK_REACH_M = 0.8;

/** Parte de las puertas y de las ventanas (sus dos contraventanas) de las casas que empiezan abiertas de día. */
export const HOUSE_OPEN_DAY = Object.freeze({ doors: 0.4, shutters: 0.5 });

/** Sorteo fijo en [0, 1) para una puerta o ventana de una partida (semilla del mapa + su id). */
function openRoll(seed, key) {
  let h = 2166136261;
  const text = `${seed | 0}|${key}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // (una vuelta más de mezcla: los ids seguidos, door_12 y door_13, no deben salir casi iguales)
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export const interactablesMethods = {
  /**
   * Abre puertas cerradas cercanas a una entidad consultando únicamente la grilla espacial
   * (filtrando colisionadores con tag === 'door') en lugar de iterar todas las puertas del mapa.
   */
  openNearbyClosedDoorsForEntity(
    entity,
    horizRadius = BOT_AI_CONFIG.doorSenseRadius,
    vertLimit = BOT_AI_CONFIG.doorSenseVertical
  ) {
    if (!this.map?.colliders) return 0;
    const nearby = this.map.colliders.queryNear(entity.x, entity.z, horizRadius, _doorSpatialQueryBuf);
    let opened = 0;
    for (let i = 0; i < nearby.length; i++) {
      const col = nearby[i];
      if (col.tag !== 'door' || col.enabled === false) continue;
      const doorId = col.meta?.doorId;
      if (!doorId) continue;
      const door = this.doorsById.get(doorId);
      // Las contraventanas no son paso: los bots no las abren al caminar
      if (!door || door.destroyed || door.isOpen || door.shutter) continue;
      if (Math.hypot(door.x - entity.x, door.z - entity.z) < horizRadius && Math.abs(door.y - entity.y) < vertLimit) {
        door.isOpen = true;
        if (door.collider) {
          door.collider.enabled = false;
          this.dropUnsupportedCharges?.([door.collider]);
        }
        opened++;
        this.io.emit(S2C.DOOR_STATE_CHANGED, {
          doorId: door.id,
          isOpen: true,
          hp: door.hp,
          destroyed: false,
          x: door.x,
          y: door.y,
          z: door.z
        });
      }
    }
    return opened;
  },

  /**
   * Puerta cerrada justo delante de quien corre hacia (mx, mz): se abre de golpe, como con la E.
   * @param {any} p
   * @param {number} mx
   * @param {number} mz
   */
  kickDoorAhead(p, mx, mz) {
    const len = Math.hypot(mx || 0, mz || 0);
    if (len < 0.3 || p.state !== PLAYER_STATE.GROUND || p.downed || p.isCrouching || p.isProne) return;
    for (const col of this.map.colliders.queryNear(p.x, p.z, KICK_REACH_M, _doorSpatialQueryBuf)) {
      if (col.tag !== 'door' || col.enabled === false) continue;
      const door = this.doorsById.get(col.meta?.doorId);
      if (!door || door.isOpen || door.destroyed || Math.abs(door.y - p.y) > 0.6) continue;
      // Del cuerpo a la hoja (no a su centro), y de frente
      const dx = Math.max(col.minX, Math.min(col.maxX, p.x)) - p.x;
      const dz = Math.max(col.minZ, Math.min(col.maxZ, p.z)) - p.z;
      const d = Math.hypot(dx, dz);
      if (d > KICK_REACH_M || (dx * mx + dz * mz) / ((d || 1) * len) < 0.7) continue;
      this.handleInteractDoor(p.id, door.id);
      return;
    }
  },

  syncMapInteractiveIndex() {
    this.doorsById.clear();
    this.windowsById.clear();
    for (const d of this.map.doors || []) {
      this.doorsById.set(d.id, d);
    }
    for (const w of this.map.windows || []) {
      this.windowsById.set(w.id, w);
    }
  },

  /**
   * Cómo empiezan la partida las puertas y contraventanas de las casas, según la hora: de día, parte de ellas abiertas
   * (HOUSE_OPEN_DAY; las mismas para todos, porque salen de la semilla del mapa) y de noche, todo cerrado: una puerta
   * abierta de noche delata que alguien pasó. La excepción de noche son las contraventanas de las casas con la luz
   * prendida (litWindowIds, HOUSE_NIGHT_LIGHTS). Solo es el comienzo: después cada quien abre y cierra como siempre. Las
   * dos hojas de una ventana van juntas. Abierta, una hoja no choca (igual que al abrirla con E).
   */
  applyHouseOpenings() {
    const day = this.timeOfDay !== 'night';
    // De noche, las casas con la luz prendida (las mismas que dibuja el cliente) dejan abiertas las contraventanas de
    // las ventanas más cercanas al bombillo: por ahí se ve el cuarto alumbrado. Sus puertas siguen cerradas
    const lit = day ? null : litWindowIds(this.map, this.seed);
    for (const d of this.map?.doors || []) {
      if (d.house === undefined || d.destroyed) continue;
      const roll = openRoll(this.seed, d.shutter ? d.window : d.id);
      if (day) d.isOpen = roll < (d.shutter ? HOUSE_OPEN_DAY.shutters : HOUSE_OPEN_DAY.doors);
      else d.isOpen = Boolean(d.shutter) && lit.has(d.window);
      if (d.collider) d.collider.enabled = !d.isOpen;
    }
  },

  serializeDoors() {
    return (this.map.doors || []).map((d) => ({
      id: d.id,
      isOpen: Boolean(d.isOpen),
      hp: d.hp,
      destroyed: Boolean(d.destroyed)
    }));
  },

  /** Fragmentos ya destruidos de cada casa destructible: [[casa, [celdas...]], ...] */
  serializeHouseDamage() {
    const out = [];
    for (const h of this.map.destructibleHouses || []) {
      const cells = [];
      for (const cell of h.cells.values()) if (cell.destroyed) cells.push(cell.c);
      if (cells.length) out.push([h.id, cells]);
    }
    return out;
  },

  /**
   * Onda expansiva sobre las casas destructibles: daña los fragmentos cercanos (a su caja, no a su centro), los
   * que llegan a 0 se destruyen y los que quedan sin apoyo hasta el suelo se derrumban con ellos. Devuelve lo que cayó
   * (breakHouseCells) para que el C4 y la Claymore apoyados ahí caigan también (dropUnsupportedCharges).
   */
  damageHousesByBlast(x, y, z, cfg) {
    const reach = cfg.radius * 0.5;
    const gone = [];
    for (const h of this.map.destructibleHouses || []) {
      if (Math.hypot(h.x - x, h.z - z) > reach + 12) continue;
      const broken = [];
      for (const cell of h.cells.values()) {
        if (cell.destroyed) continue;
        const d = distanceToCell(cell, x, y, z);
        if (d > reach) continue;
        cell.hp -= Math.round(cfg.damage * 1.5 * (1 - 0.85 * (d / reach)));
        if (cell.hp <= 0) broken.push(cell.c);
      }
      for (const box of this.breakHouseCells(h, broken, x, y, z)) gone.push(box);
    }
    return gone;
  },

  /**
   * Un tiro que erosiona un fragmento de casa (la M2 .50: WEAPONS.hmg_m2.houseChunkDamage): le quita vida y, si llega a 0,
   * cae como con una explosión (con lo que quede sin apoyo).
   * @param {{ house: number, cell: string } | undefined} meta datos del choque 'house_chunk'
   */
  erodeHouseChunk(meta, damage, point) {
    const h = meta && (this.map.destructibleHouses || []).find((house) => house.id === meta.house);
    const cell = h?.cells.get(meta.cell);
    if (!cell || cell.destroyed) return;
    cell.hp -= damage;
    if (cell.hp <= 0) this.breakHouseCells(h, [cell.c], point.x, point.y, point.z);
  },

  /**
   * Destruye fragmentos, derrumba los que quedan sin apoyo y avisa a todos. Devuelve las cajas de lo que cayó: los
   * fragmentos ({ min, max }) y las cajas de colisión de las puertas y los vidrios que se fueron con ellos.
   */
  breakHouseCells(h, broken, x, y, z) {
    if (!broken.length) return [];
    markCellsDestroyed(h, broken);
    const fallen = findUnsupportedCells(h);
    markCellsDestroyed(h, fallen);
    // Lo que estaba en esos fragmentos (vidrios, puertas y contraventanas) se cae con ellos
    const gone = [...broken, ...fallen].map((c) => h.cells.get(c)).filter(Boolean);
    const inGone = (px, py, pz, reach = 0.3) => gone.some((cell) => distanceToCell(cell, px, py, pz) < reach);
    /** @type {any[]} */
    const boxes = [...gone];
    for (const id of h.windowIds || []) {
      const win = this.windowsById.get(id);
      if (win && !win.broken && inGone(win.x, win.y + win.height * 0.5, win.z)) {
        this.shatterWindow(win);
        if (win.collider) boxes.push(win.collider);
      }
    }
    for (const id of h.doorIds || []) {
      const door = this.doorsById.get(id);
      // Una puerta doble (más de 1,9 m) queda lejos de sus jambas: ninguna ocupa su centro. Cae con la jamba de su lado
      const reach = door && door.width > 1.9 ? door.width * 0.5 + 0.1 : 0.3;
      if (door && !door.destroyed && inGone(door.x, door.y + door.height * 0.5, door.z, reach)) {
        this.damageDoor(door, door.hp);
        if (door.collider) boxes.push(door.collider);
      }
    }
    this.io.emit(S2C.HOUSE_CHUNKS_DESTROYED, {
      house: h.id,
      cells: broken,
      fallen,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      z: Math.round(z * 100) / 100
    });
    return boxes;
  },

  serializeBrokenWindows() {
    return (this.map.windows || []).filter((w) => w.broken).map((w) => w.id);
  },

  handleInteractDoor(socketId, doorId) {
    if (this.phase !== GAME_PHASE.PLAYING) return;
    const p = this.players.get(socketId);
    if (!p || !p.alive || p.state !== PLAYER_STATE.GROUND) return;
    const door = this.doorsById.get(doorId);
    if (!door || door.destroyed) return;
    if (Math.hypot(door.x - p.x, door.z - p.z) > 3.8 || Math.abs(door.y - p.y) > 2.4) return;

    door.isOpen = !door.isOpen;
    if (door.collider) door.collider.enabled = !door.isOpen;
    // Un C4 o una Claymore pegados a la hoja se quedan sin apoyo al abrirla: caen al piso
    if (door.isOpen && door.collider) this.dropUnsupportedCharges?.([door.collider]);
    this.io.emit(S2C.DOOR_STATE_CHANGED, {
      doorId: door.id,
      // Quién la movió (lo pone el servidor; los demás ven su mano en la puerta)
      playerId: p.id,
      isOpen: door.isOpen,
      hp: door.hp,
      destroyed: false,
      x: door.x,
      y: door.y,
      z: door.z
    });
  },

  handleBreakWindow(socketId, windowId) {
    if (this.phase !== GAME_PHASE.PLAYING) return;
    const p = this.players.get(socketId);
    if (!p || !p.alive) return;
    const win = this.windowsById.get(windowId);
    if (!win || win.broken) return;
    if (Math.hypot(win.x - p.x, win.z - p.z) > 4.2) return;
    this.shatterWindow(win);
  },

  shatterWindow(win) {
    if (!win || win.broken) return;
    win.broken = true;
    if (win.collider) win.collider.enabled = false;
    this.io.emit(S2C.WINDOW_BROKEN, {
      windowId: win.id,
      x: win.x,
      y: win.y + win.height * 0.5,
      z: win.z
    });
  },

  damageDoor(door, amount) {
    if (!door || door.destroyed) return;
    door.hp = Math.max(0, door.hp - amount);
    if (door.hp <= 0) {
      door.destroyed = true;
      door.isOpen = true;
      if (door.collider) door.collider.enabled = false;
    }
    this.io.emit(S2C.DOOR_STATE_CHANGED, {
      doorId: door.id,
      isOpen: door.isOpen,
      hp: door.hp,
      destroyed: door.destroyed,
      x: door.x,
      y: door.y + door.height * 0.5,
      z: door.z
    });
  },

  /** IDs de estructuras destructibles del Gran Malecón ya derribadas. */
  serializeMaleconDestroyed() {
    return (this.map?.maleconDestructibles || []).filter((d) => d.destroyed).map((d) => d.id);
  },

  /** Árboles con fruta que no están llenos: [treeId, racimos] (al empezar o entrar a mitad de partida). */
  serializeMaleconFruits() {
    const out = [];
    for (const t of this.map?.maleconTrees || []) {
      if (isFruitTree(t) && !t.destroyed && t.fruits < FRUIT_TREE.maxFruits) out.push([t.id, t.fruits]);
    }
    return out;
  },

  /** Agarrar un racimo de un árbol con fruta (uva de playa): cura FRUIT_TREE.heal y el racimo vuelve a crecer. */
  handlePickFruit(socketId, treeId) {
    if (this.phase !== GAME_PHASE.PLAYING || !isMaleconMapId(this.map?.mapId)) return;
    const p = this.players.get(socketId);
    // (con la vida llena no se gasta el racimo)
    if (!p || !p.alive || p.state !== PLAYER_STATE.GROUND || p.hp >= p.maxHp) return;
    const tree = this.map.maleconTrees?.[treeId];
    if (!isFruitTree(tree) || tree.destroyed || !(tree.fruits > 0)) return;
    if (!fruitReachable(tree, p.x, p.y, p.z)) return;
    tree.fruits -= 1;
    const clock = this.attractionClockSec || 0;
    if (!tree.fruitRegrowAt) tree.fruitRegrowAt = clock + FRUIT_TREE.regrowSec;
    (this._fruitRegrowing ||= new Set()).add(tree);
    p.hp = Math.min(p.maxHp, p.hp + FRUIT_TREE.heal);
    this.io.emit(S2C.FRUIT_STATE, { treeId: tree.id, fruits: tree.fruits, by: socketId });
  },

  /**
   * Al empezar una partida o una ronda: nadie sigue montado en una atracción (si no, quien ganó en la rueda aparecía
   * en su cabina al aterrizar en la siguiente) y se olvidan los árboles con fruta del mapa anterior (sus ids se repiten
   * en el nuevo y el cliente les cambiaba los racimos).
   */
  resetMatchInteractState() {
    this._fruitRegrowing?.clear();
    this.resetContainers?.();
    for (const p of this.players.values()) p.ridingAttraction = null;
  },

  /** Racimos que vuelven a crecer (uno cada FRUIT_TREE.regrowSec por árbol). */
  updateFruitTrees() {
    const set = this._fruitRegrowing;
    if (!set?.size) return;
    const clock = this.attractionClockSec || 0;
    for (const tree of set) {
      if (tree.destroyed || tree.fruits >= FRUIT_TREE.maxFruits) {
        tree.fruitRegrowAt = 0;
        set.delete(tree);
        continue;
      }
      if (clock < tree.fruitRegrowAt) continue;
      tree.fruits += 1;
      tree.fruitRegrowAt = tree.fruits < FRUIT_TREE.maxFruits ? clock + FRUIT_TREE.regrowSec : 0;
      if (!tree.fruitRegrowAt) set.delete(tree);
      this.io.emit(S2C.FRUIT_STATE, { treeId: tree.id, fruits: tree.fruits });
    }
  },

  /** Estado actual de las atracciones interactivas del Malecón (reloj + puertas de las 24 cabinas). */
  serializeAttractionState() {
    const ferris = this.map?.attractions?.ferris;
    const south = this.map?.southContext;
    if (!ferris && !south) return null;
    const out = {
      elapsedSec: Number((this.attractionClockSec || 0).toFixed(3)),
      cabinDoorsOpen: ferris ? [...ferris.cabinDoorsOpen] : []
    };
    // Quién va en una cabina o en el carrusel (el propio cliente se pega o se suelta según esto; los demás lo ven ahí)
    const riders = {};
    for (const [id, pl] of this.players) {
      if (pl.ridingAttraction) riders[id] = serializeRide(pl.ridingAttraction);
    }
    out.riders = riders;
    // Zona Sur: mando del puente levadizo (fase, reloj en que empezó y ángulo de partida; el cliente lo anima igual)
    if (south?.bascule) {
      const b = south.bascule;
      out.bascule = { phase: b.phase, since: Number(b.since.toFixed(3)), from: Number((b.from || 0).toFixed(4)) };
    }
    return out;
  },

  /** Onda expansiva sobre nodos extras.destructible === true del Gran Malecón del Río. */
  damageMaleconDestructiblesByBlast(x, y, z, cfg) {
    const list = this.map?.maleconDestructibles;
    if (!list || !list.length) return;
    const reach = cfg.radius * 1.15;
    for (const item of list) {
      if (item.destroyed) continue;
      // Distancia mínima al pivote ground-center o a sus colisionadores
      let d = Math.hypot(item.pivot[0] - x, item.pivot[1] + item.size[1] * 0.4 - y, item.pivot[2] - z);
      for (const col of item.colliders) {
        const dx = Math.max(col.minX - x, 0, x - col.maxX);
        const dy = Math.max(col.minY - y, 0, y - col.maxY);
        const dz = Math.max(col.minZ - z, 0, z - col.maxZ);
        const dc = Math.hypot(dx, dy, dz);
        if (dc < d) d = dc;
      }
      if (d > reach) continue;
      const dmg = Math.max(25, Math.round(cfg.damage * 1.8 * (1 - 0.65 * (d / reach))));
      item.hp = Math.max(0, item.hp - dmg);
      if (item.hp <= 0) {
        item.destroyed = true;
        for (const col of item.colliders) col.enabled = false;
        // Si algún jugador estaba montado en esta atracción, desmontarlo con seguridad
        for (const p of this.players.values()) {
          if (p.ridingAttraction && p.ridingAttraction.destructibleId === item.id) {
            p.ridingAttraction = null;
          }
        }
        this.io.emit(S2C.MALECON_PROP_DESTROYED, {
          id: item.id,
          name: item.name,
          sector: item.sector,
          pivot: item.pivot,
          size: item.size,
          x: Math.round(x * 100) / 100,
          y: Math.round(y * 100) / 100,
          z: Math.round(z * 100) / 100
        });
      }
    }
  },

  /** Daño a un árbol/mangle del Gran Malecón por arma cuerpo a cuerpo (machete/cuchillo), bala o explosivo. */
  damageMaleconTree(treeId, damage, hitX, hitY, hitZ, dirX = 1, dirZ = 0, weaponKind = 'bullet') {
    const trees = this.map?.maleconTrees;
    if (!trees || treeId < 0 || treeId >= trees.length) return;
    const tree = trees[treeId];
    if (!tree || tree.destroyed) return;
    tree.hp = Math.max(0, tree.hp - Math.max(1, Math.round(damage)));
    if (tree.hp > 0) {
      this.io.emit(S2C.MALECON_TREE_HIT, {
        treeId,
        x: Math.round(hitX * 100) / 100,
        y: Math.round(hitY * 100) / 100,
        z: Math.round(hitZ * 100) / 100,
        hp: tree.hp,
        maxHp: tree.maxHp,
        weaponKind
      });
      return;
    }
    tree.destroyed = true;
    if (tree.collider) tree.collider.enabled = false;
    // Derribado ya no da fruta (el cliente esconde sus racimos con el árbol)
    tree.fruits = 0;
    tree.fruitRegrowAt = 0;
    const len = Math.hypot(dirX, dirZ) || 1;
    this.io.emit(S2C.MALECON_TREE_FELLED, {
      treeId,
      kind: tree.kind,
      variant: tree.variant,
      instIndex: tree.instIndex,
      x: tree.x,
      y: tree.y,
      z: tree.z,
      scale: tree.scale,
      dirX: Math.round((dirX / len) * 1000) / 1000,
      dirZ: Math.round((dirZ / len) * 1000) / 1000,
      weaponKind
    });
  },

  /** Onda expansiva de granada/C4/cohete: derriba varios árboles y mangles cercanos a la vez. */
  damageMaleconTreesByBlast(x, y, z, cfg) {
    const trees = this.map?.maleconTrees;
    if (!trees || !trees.length) return;
    const reach = (cfg?.radius || 6) * 1.45;
    for (let i = 0; i < trees.length; i++) {
      const tree = trees[i];
      if (tree.destroyed) continue;
      const dx = tree.x - x;
      const dz = tree.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist > reach) continue;
      const dmg = Math.max(60, Math.round((cfg?.damage || 110) * 1.8 * (1 - 0.5 * (dist / reach))));
      this.damageMaleconTree(tree.id, dmg, tree.x, tree.y + 1.4, tree.z, dx || 1, dz || 0, 'explosive');
    }
  },

  /** Interacción con la Luna del Río (abrir puertas de cabina / entrar / salir) y Carrusel Veneciano. */
  handleInteractAttraction(socketId, { attraction, action, cabinIndex = 1 }) {
    if (this.phase !== GAME_PHASE.PLAYING || !isMaleconMapId(this.map?.mapId)) return;
    const p = this.players.get(socketId);
    if (!p || !p.alive || p.state !== PLAYER_STATE.GROUND) return;
    // Puente levadizo: se maneja desde su caseta (dentro o junto a ella); el servidor decide y lo manda a todos
    if (attraction === 'bascule') {
      const south = this.map.southContext;
      const cab = this.map.basculeCabinWorld;
      if (!south?.bascule || !cab || p.ridingAttraction) return;
      if (!nearBasculeCabin(cab, p.x, p.z) || p.y - (this.map.getTerrainHeightAt?.(p.x, p.z) ?? p.y) > 4.5) return;
      const clock = this.attractionClockSec || 0;
      // Medio segundo entre órdenes: evita que un rebote de la tecla lo suba y lo baje en el mismo instante
      if (clock - (south.basculeLastCmdAt ?? -1) < 0.5) return;
      if (!commandBascule(south.bascule, clock, action)) return;
      south.basculeLastCmdAt = clock;
      south.basculeOperator = socketId;
      this.map.updateSouthClock?.(clock);
      this.io.emit(S2C.ATTRACTION_STATE, this.serializeAttractionState());
      return;
    }

    const attrs = this.map.attractions;
    if (!attrs) return;

    if (attraction === 'ferris' && attrs.ferris) {
      const ferris = attrs.ferris;
      const clock = this.attractionClockSec || 0;
      const idx = Math.max(1, Math.min(ferris.cabins.length, cabinIndex));
      const pose = getFerrisCabinPose(ferris, idx, clock);
      const flat = Math.hypot(pose.x - p.x, pose.z - p.z);

      if (action === 'toggle_door') {
        if ((flat > 5 || Math.abs(pose.floorY - p.y) > 2.5) && p.ridingAttraction?.cabinIndex !== idx) return;
        ferris.cabinDoorsOpen[idx - 1] = !ferris.cabinDoorsOpen[idx - 1];
        this.io.emit(S2C.ATTRACTION_STATE, this.serializeAttractionState());
      } else if (action === 'enter') {
        // Solo la cabina que está abajo, sobre la losa, por el lado de la puerta y con puesto libre
        if (p.ridingAttraction || Math.abs(pose.floorY - p.y) > 1.6 || !cabinDown(ferris, idx, clock) || !ferrisDoorInReach(ferris, pose, p.x, p.z)) return;
        const slot = freeFerrisSlot(this.players, idx);
        if (slot < 0) return;
        // Va hasta la puerta, la abre, entra y se cierra: el recorrido sale del reloj (updatePlayerAttractionRide)
        const front = ferrisLocalToWorld(ferris, pose, 0, FERRIS_RIDE.handZ);
        p.ridingAttraction = Object.assign(
          startFerrisEnter(idx, slot, p, groundUnder(this.map, front.x, front.z, p.y + 0.5), clock, Math.hypot(front.x - p.x, front.z - p.z)),
          { destructibleId: ferris.parentDestructibleId }
        );
        this.io.emit(S2C.ATTRACTION_STATE, this.serializeAttractionState());
      } else if (action === 'exit') {
        const ride = p.ridingAttraction;
        if (ride?.type !== 'ferris' || ride.phase !== 'in') return;
        // Se baja al llegar abajo; en lo alto sigue en la cabina
        if (!cabinDown(ferris, ride.cabinIndex, clock)) return;
        const exitPose = getFerrisCabinPose(ferris, ride.cabinIndex, clock);
        // Afuera, en la losa frente a la puerta, de pie sobre el suelo (sin caída)
        const hub = { x: ferris.pivotWorld[0], z: ferris.pivotWorld[2] };
        const along = ferrisWorldToLocal(ferris, hub, exitPose.x, exitPose.z).lx + (ride.slot ? 0.3 : -0.3);
        const edge = FERRIS_PLATFORM.halfX - 0.35;
        const to = ferrisLocalToWorld(ferris, hub, Math.max(-edge, Math.min(edge, along)), FERRIS_RIDE.outZ);
        startFerrisExit(ride, clock, { x: to.x, y: groundUnder(this.map, to.x, to.z, exitPose.floorY + 0.5), z: to.z });
        this.io.emit(S2C.ATTRACTION_STATE, this.serializeAttractionState());
      }
    } else if (attraction === 'carousel' && attrs.carousel) {
      const car = attrs.carousel;
      const dist = Math.hypot(car.centerWorld[0] - p.x, car.centerWorld[2] - p.z);
      if (action === 'enter' && !p.ridingAttraction && dist <= car.radius + 3.2 && Math.abs(p.y - car.deckY) < 2.2) {
        p.ridingAttraction = {
          type: 'carousel',
          destructibleId: car.parentDestructibleId
        };
        const ang = Math.atan2(p.z - car.centerWorld[2], p.x - car.centerWorld[0]);
        const r = Math.min(car.radius - 0.85, Math.max(1.6, dist));
        p.x = car.centerWorld[0] + Math.cos(ang) * r;
        p.z = car.centerWorld[2] + Math.sin(ang) * r;
        p.y = car.deckY + 0.04;
        p.vy = 0;
        p.onGround = true;
        p.fallPeakY = p.y;
        this.io.emit(S2C.ATTRACTION_STATE, this.serializeAttractionState());
      } else if (action === 'exit' && p.ridingAttraction?.type === 'carousel') {
        p.ridingAttraction = null;
        const ang = Math.atan2(p.z - car.centerWorld[2], p.x - car.centerWorld[0]);
        p.x = car.centerWorld[0] + Math.cos(ang) * (car.radius + 1.2);
        p.z = car.centerWorld[2] + Math.sin(ang) * (car.radius + 1.2);
        p.y = groundUnder(this.map, p.x, p.z, car.deckY + 1);
        p.vy = 0;
        p.onGround = true;
        p.fallPeakY = p.y;
        this.io.emit(S2C.ATTRACTION_STATE, this.serializeAttractionState());
      }
    }
  },

  /** Reloj de atracciones a todos cada IDLE_SYNC_SEC: cargar el mapa dejaba al cliente unos segundos corrido. */
  syncAttractionClock() {
    const clock = this.attractionClockSec || 0;
    if (!this.map?.attractions?.ferris || Math.abs(clock - (this._rideSyncAt ?? -9)) < IDLE_SYNC_SEC) return;
    this._rideSyncAt = clock;
    this.io.emit(S2C.ATTRACTION_STATE, this.serializeAttractionState());
  },

  /** Mantiene al jugador sincronizado con la cabina de la Luna del Río o la plataforma del Carrusel Veneciano. */
  updatePlayerAttractionRide(p, dt) {
    if (p.ridingAttraction && (!p.alive || p.state !== PLAYER_STATE.GROUND)) p.ridingAttraction = null;
    if (!isMaleconMapId(this.map?.mapId) || !this.map.attractions) return;
    const { ferris, carousel } = this.map.attractions;

    // 1. Dentro de una cabina de la Luna del Río: heredar su posición exacta en cada tick
    if (p.ridingAttraction?.type === 'ferris' && ferris) {
      const ride = p.ridingAttraction;
      const clock = this.attractionClockSec || 0;
      const was = ride.phase;
      const w = ferrisRiderWorld(ferris, ride, clock);
      // Subiendo o bajando camina de verdad; dentro, la velocidad (respecto a la cabina) la pone stepPlayer
      if (was !== 'in') {
        p.vx = ride.phase === 'in' ? 0 : (w.x - p.x) / dt;
        p.vz = ride.phase === 'in' ? 0 : (w.z - p.z) / dt;
      }
      p.x = w.x;
      p.y = w.y;
      p.z = w.z;
      p.vy = 0;
      p.onGround = true;
      p.fallPeakY = p.y;
      p.airPeakY = p.y;
      if (w.done) {
        p.ridingAttraction = null;
        p.vx = 0;
        p.vz = 0;
        p.isCrouching = false;
      }
      if (ride.phase !== was || w.done || Math.abs(clock - (this._rideSyncAt ?? -9)) >= RIDE_SYNC_SEC) {
        this._rideSyncAt = clock;
        this.io.emit(S2C.ATTRACTION_STATE, this.serializeAttractionState());
      }
      return;
    }

    // 2. Sobre la plataforma del Carrusel Veneciano (automático al pararse encima o al subir con [E])
    if (carousel) {
      const dx = p.x - carousel.centerWorld[0];
      const dz = p.z - carousel.centerWorld[2];
      const dist = Math.hypot(dx, dz);
      const onDeck = dist <= carousel.radius && Math.abs(p.y - carousel.deckY) < 0.85;
      if (onDeck || p.ridingAttraction?.type === 'carousel') {
        const next = stepCarouselRider(carousel, p.x, p.z, dt);
        p.x = next.x;
        p.z = next.z;
        if (p.ridingAttraction?.type === 'carousel') {
          p.y = carousel.deckY + 0.04;
          p.vy = 0;
          p.onGround = true;
        }
      }
    }
  },

  /** Cambia el modo Día/Noche global de la sala/partida y lo difunde a todos los clientes. */
  setTimeOfDay(mode) {
    this.timeOfDay = sanitizeTimeOfDay(mode);
    this.io.emit(S2C.TIME_OF_DAY_CHANGED, { timeOfDay: this.timeOfDay });
    if (this.phase === GAME_PHASE.LOBBY) this.broadcastLobbyState();
  }
};
