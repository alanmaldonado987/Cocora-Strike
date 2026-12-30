// client/js/world/zombieWorld.js
// Modo Zombie: lo que se ve y se toca del mapa del modo (la distribución de cada mapa, ZOMBIE_LAYOUTS en
// shared/zombieMode.js):
//   - Barreras: un muro de tablas de lado a lado del área, con su precio pintado, por tramos que siguen el suelo. El
//     choque son las mismas cajas que pone el servidor (addZombieBarriers) en el mapa del cliente; al comprarla se
//     apagan y se quita el muro. En los mapas grandes, una cerca igual (sin precio: no se compra) rodea el área.
//   - Armas de pared: un poste con un tablero que dice el arma y lo que cuesta.
//   - Caja de armas (un cajón con su tablero) y puestos de ventajas (tablero con el nombre y lo que hace).
//   - Máquina de mejora (tablero morado), cartel de revivir aliados (rojo) y potenciadores: un modelo por cada uno que
//     gira donde cayó el zombi (zombiePowerups.js).
// `nearest` dice qué se puede comprar desde donde está el jugador (main.js muestra el aviso y manda la compra con E).

import * as THREE from 'three';
import { LOOT_TYPES } from '/shared/mapData.js';
import { ZOMBIE_CONFIG, ZOMBIE_LAYOUT, ZOMBIE_PERKS, ZOMBIE_POWERUPS, ZOMBIE_WALL, addZombieBarriers, zombieLayoutFor } from '/shared/zombieMode.js';
import { animatePowerupModel, createPowerupModel, disposePowerupModels } from './zombiePowerups.js';

/** Largo (m) de cada repetición de la textura del muro: un precio cada tantos metros. */
const WALL_TILE_M = 8;
const BOARD_W = 1.5;
const BOARD_H = 0.85;
const BOARD_Y = 1.75;

/** Nombre corto del arma para el tablero y el aviso. */
export function wallWeaponLabel(weapon) {
  return LOOT_TYPES[weapon]?.label || weapon;
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(/** @type {CanvasRenderingContext2D} */ (c.getContext('2d')), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Tablas verticales oscuras con una franja de aviso arriba y el precio pintado con brocha (la cerca va sin precio). */
function wallTexture(cost) {
  const tex = canvasTexture(512, 256, (g, w, h) => {
    g.fillStyle = '#2b211a';
    g.fillRect(0, 0, w, h);
    const plank = 32;
    for (let x = 0; x < w; x += plank) {
      const shade = 34 + ((x / plank) * 37) % 22;
      g.fillStyle = `rgb(${shade + 22}, ${shade + 8}, ${shade - 4})`;
      g.fillRect(x + 1, 0, plank - 2, h);
    }
    // Travesaños y franja amarilla y negra
    g.fillStyle = 'rgba(20, 14, 10, 0.75)';
    g.fillRect(0, 70, w, 10);
    g.fillRect(0, 196, w, 10);
    for (let x = -32; x < w; x += 32) {
      g.fillStyle = (x / 32) % 2 ? '#111' : '#eab308';
      g.beginPath();
      g.moveTo(x, 22);
      g.lineTo(x + 32, 22);
      g.lineTo(x + 48, 0);
      g.lineTo(x + 16, 0);
      g.fill();
    }
    if (cost == null) return;
    g.font = '900 78px "Arial Black", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(0, 0, 0, 0.55)';
    g.fillText(String(cost), w / 2 + 3, 141);
    g.fillStyle = '#f3ead7';
    g.fillText(String(cost), w / 2, 138);
  });
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Tablero de un puesto: nombre arriba y, en grande, el precio o lo que hace (se lee de noche: material sin luces). */
function boardTexture(label, cost, accent = '#eab308') {
  return canvasTexture(512, 288, (g, w, h) => {
    g.fillStyle = '#16110d';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = accent;
    g.lineWidth = 8;
    g.strokeRect(8, 8, w - 16, h - 16);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#f3ead7';
    let size = 44;
    do {
      g.font = `800 ${size}px Arial, sans-serif`;
      size -= 2;
    } while (g.measureText(label).width > w - 48 && size > 18);
    g.fillText(label, w / 2, 96);
    g.fillStyle = accent;
    size = 96;
    do {
      g.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
      size -= 4;
    } while (g.measureText(String(cost)).width > w - 48 && size > 28);
    g.fillText(String(cost), w / 2, 196);
  });
}

/**
 * @param {{ scene: import('three').Scene }} deps
 */
export function createZombieWorld({ scene }) {
  /** La distribución del mapa de la partida (la del Pueblo hasta que haya mapa). */
  let layout = ZOMBIE_LAYOUT;
  /** @type {any} */
  let map = null;
  /** @type {import('three').Group | null} */
  let group = null;
  /** Las cajas de choque de cada muro (barreras y cerca), por id. @type {Map<string, any[]>} */
  let colliders = new Map();
  /** Los tramos dibujados de cada muro, por id. @type {Map<string, import('three').Object3D[]>} */
  const walls = new Map();
  const opened = new Set();
  /** Casas que tumbó un jefe: sus huellas, las cajas apagadas y, por malla, los vértices de antes. */
  const razed = new Set();
  /** @type {any[]} */
  const razedColliders = [];
  /** @type {Map<import('three').Mesh, { pos: any, col: any }>} */
  const razedMeshes = new Map();
  /** @type {{ dispose(): void }[]} */
  const disposables = [];

  function build(m) {
    map = m;
    layout = zombieLayoutFor(m.mapId);
    colliders = addZombieBarriers(m, layout);
    m.physics?.refresh?.();
    group = new THREE.Group();
    group.name = 'zombie-mode';
    // Cada muro se dibuja tramo a tramo sobre sus propias cajas de choque: así sigue el suelo y no deja huecos. La caja
    // sigue blockHeight m más arriba como pared invisible: eso no se dibuja
    for (const [id, cols] of colliders) {
      const def = layout.barriers.find((b) => b.id === id);
      const tex = wallTexture(def ? def.cost : null);
      const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0x2a2018 });
      disposables.push(mat, tex);
      const meshes = [];
      for (const col of cols) {
        const topY = col.maxY - ZOMBIE_WALL.blockHeight;
        const [sx, sy, sz] = [col.maxX - col.minX, topY - col.minY, col.maxZ - col.minZ];
        const geo = new THREE.BoxGeometry(sx, sy, sz);
        // Un precio cada WALL_TILE_M a lo largo del muro (la textura va en las caras largas)
        const uv = geo.getAttribute('uv');
        const along = Math.max(sx, sz) / WALL_TILE_M;
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * along);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set((col.minX + col.maxX) / 2, (col.minY + topY) / 2, (col.minZ + col.maxZ) / 2);
        group.add(mesh);
        meshes.push(mesh);
        disposables.push(geo);
      }
      walls.set(id, meshes);
    }
    // Los tableros se paran sobre lo que se pisa (en el barco, la cubierta y no el casco)
    const groundAt = typeof m.getGroundHeightAt === 'function' ? (x, z) => m.getGroundHeightAt(x, z) : (x, z) => m.getTerrainHeightAt(x, z);
    const postGeo = new THREE.BoxGeometry(0.14, BOARD_Y, 0.14);
    const boardGeo = new THREE.BoxGeometry(BOARD_W, BOARD_H, 0.07);
    const dark = new THREE.MeshLambertMaterial({ color: 0x2b211a });
    disposables.push(postGeo, boardGeo, dark);
    const addBoard = (x, z, title, big, accent) => {
      const y = groundAt(x, z);
      const tex = boardTexture(title, big, accent);
      const face = new THREE.MeshBasicMaterial({ map: tex });
      disposables.push(tex, face);
      const post = new THREE.Mesh(postGeo, dark);
      post.position.set(x, y + BOARD_Y / 2, z);
      // Caras ±Z con el letrero (hacia la calle y hacia las casas)
      const board = new THREE.Mesh(boardGeo, [dark, dark, dark, dark, face, face]);
      board.position.set(x, y + BOARD_Y, z);
      group.add(post, board);
      return y;
    };
    for (const def of layout.wallWeapons) addBoard(def.x, def.z, wallWeaponLabel(def.weapon), def.cost);
    for (const st of layout.perkStations) addBoard(st.x, st.z, ZOMBIE_PERKS[st.perk].name, ZOMBIE_PERKS[st.perk].desc, '#4ade80');
    if (layout.upgradeStation) addBoard(layout.upgradeStation.x, layout.upgradeStation.z, 'Mejorar arma', ZOMBIE_CONFIG.costs.upgrade, '#c084fc');
    if (layout.grenadeStation) addBoard(layout.grenadeStation.x, layout.grenadeStation.z, `Granadas ×${ZOMBIE_CONFIG.grenadePack}`, ZOMBIE_CONFIG.costs.grenades, '#fb923c');
    if (layout.reviveStation) addBoard(layout.reviveStation.x, layout.reviveStation.z, 'Revivir aliados', ZOMBIE_CONFIG.costs.revive, '#f87171');
    if (layout.mysteryBox) {
      const { x, z } = layout.mysteryBox;
      const y = addBoard(x, z - 0.6, 'Caja de armas', ZOMBIE_CONFIG.costs.mysteryBox, '#60a5fa');
      const crateGeo = new THREE.BoxGeometry(1.7, 0.7, 0.8);
      const crateMat = new THREE.MeshLambertMaterial({ color: 0x4a3423, emissive: 0x10203a });
      disposables.push(crateGeo, crateMat);
      const crate = new THREE.Mesh(crateGeo, crateMat);
      crate.position.set(x, y + 0.35, z);
      group.add(crate);
    }
    scene.add(group);
  }

  // Potenciadores en el suelo: el modelo de cada uno, girando y subiendo y bajando
  /** @type {Map<string, import('three').Object3D>} */
  const powerups = new Map();
  let spinTimer = 0;
  function spin() {
    const t = performance.now() / 1000;
    for (const mesh of powerups.values()) animatePowerupModel(mesh, t);
  }
  function addPowerup(pu) {
    if (!group || powerups.has(pu.id) || !ZOMBIE_POWERUPS[pu.type]) return;
    const mesh = createPowerupModel(pu.type);
    if (!mesh) return;
    mesh.position.set(pu.x, pu.y + 1, pu.z);
    group.add(mesh);
    powerups.set(pu.id, mesh);
    if (!spinTimer) spinTimer = setInterval(spin, 33);
  }
  function removePowerup(id) {
    const mesh = powerups.get(id);
    if (!mesh) return;
    group?.remove(mesh);
    powerups.delete(id);
    if (!powerups.size) {
      clearInterval(spinTimer);
      spinTimer = 0;
    }
  }

  /** Quita lo del modo: el mapa puede servir para otra partida, así que sus muros quedan apagados. */
  function clear() {
    if (!map) return;
    for (const cols of colliders.values()) for (const col of cols) col.enabled = false;
    restoreHouses();
    map.physics?.refresh?.();
    for (const id of [...powerups.keys()]) removePowerup(id);
    disposePowerupModels();
    if (group) scene.remove(group);
    for (const d of disposables.splice(0)) d.dispose();
    walls.clear();
    opened.clear();
    colliders = new Map();
    group = null;
    map = null;
  }

  /**
   * Un jefe tumbó una casa (`box` = [minX, maxX, minZ, maxZ], del servidor): sus cajas dejan de chocar y el dibujo del
   * pueblo se aplasta ahí mismo en escombros (las casas van fundidas por cuartos: se mueven sus vértices).
   */
  function razeHouse(box) {
    if (!map || !Array.isArray(box) || razed.has(box.join())) return;
    razed.add(box.join());
    const [minX, maxX, minZ, maxZ] = box;
    const inside = (x, z, pad) => x >= minX - pad && x <= maxX + pad && z >= minZ - pad && z <= maxZ + pad;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const near = [];
    map.colliders.queryNear(cx, cz, Math.hypot(maxX - minX, maxZ - minZ), near);
    for (const col of near) {
      if (col.tag !== 'scenario_house' || !col.enabled || !inside((col.minX + col.maxX) / 2, (col.minZ + col.maxZ) / 2, 0.1)) continue;
      col.enabled = false;
      razedColliders.push(col);
    }
    map.physics?.refresh?.();
    const ground = map.getTerrainHeightAt(cx, cz);
    scene.traverse((o) => {
      if (!o.isMesh || !String(o.name).startsWith('pueblo_') || o.name.endsWith('_todo')) return;
      const pos = o.geometry.getAttribute('position');
      const col = o.geometry.getAttribute('color');
      let saved = razedMeshes.get(o);
      let touched = false;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const h = pos.getY(i) - ground;
        if (h < 0.06 || !inside(x, z, 0.4)) continue;
        if (!saved) {
          saved = { pos: pos.array.slice(), col: col?.array.slice() };
          razedMeshes.set(o, saved);
        }
        // Escombros: casi a ras de suelo, corridos al azar (el mismo azar para todos: sale del índice)
        const r = (n) => (((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1) + 1) % 1;
        pos.setXYZ(i, x + (r(1) - 0.5) * 1.6, ground + 0.05 + h * 0.09 + r(2) * 0.45, z + (r(3) - 0.5) * 1.6);
        if (col) col.setXYZ(i, col.getX(i) * 0.5, col.getY(i) * 0.46, col.getZ(i) * 0.44);
        touched = true;
      }
      if (!touched) return;
      pos.needsUpdate = true;
      if (col) col.needsUpdate = true;
      o.geometry.computeBoundingSphere();
      o.geometry.computeBoundingBox();
    });
  }

  /** Las casas caídas vuelven a estar en pie (el mapa puede servir para otra partida). */
  function restoreHouses() {
    for (const col of razedColliders.splice(0)) col.enabled = true;
    for (const [mesh, saved] of razedMeshes) {
      const pos = mesh.geometry.getAttribute('position');
      pos.array.set(saved.pos);
      pos.needsUpdate = true;
      const col = mesh.geometry.getAttribute('color');
      if (col && saved.col) {
        col.array.set(saved.col);
        col.needsUpdate = true;
      }
      mesh.geometry.computeBoundingSphere();
      mesh.geometry.computeBoundingBox();
    }
    razedMeshes.clear();
    razed.clear();
  }

  /** Barrera comprada: se quita el muro y deja de chocar. */
  function openBarrier(id) {
    if (!map || opened.has(id)) return;
    opened.add(id);
    for (const col of colliders.get(id) || []) col.enabled = false;
    map.physics?.refresh?.();
    for (const mesh of walls.get(id) || []) group?.remove(mesh);
  }

  /**
   * Pone el modo sobre el mapa de la partida (lo arma si hace falta) con las barreras que ya se compraron.
   * @param {any} m mapa del cliente
   * @param {{ opened?: string[], powerups?: any[] } | null} data resumen del servidor
   */
  function sync(m, data) {
    if (!m?.colliders) return;
    if (m !== map) {
      clear();
      build(m);
    }
    for (const id of data?.opened || []) openBarrier(id);
    for (const box of data?.razed || []) razeHouse(box);
    if (data?.powerups) {
      const ids = new Set(data.powerups.map((pu) => pu.id));
      for (const id of [...powerups.keys()]) if (!ids.has(id)) removePowerup(id);
      for (const pu of data.powerups) addPowerup(pu);
    }
  }

  /**
   * Lo que se puede comprar desde (x, z): el puesto más cercano (arma de pared, caja o ventaja) o una barrera cerrada
   * a un paso.
   * @returns {{ kind: 'weapon' | 'barrier' | 'box' | 'perk' | 'upgrade', id: string, def: any } | null}
   */
  function nearest(x, z) {
    if (!map) return null;
    /** @type {{ kind: 'weapon' | 'barrier' | 'box' | 'perk' | 'upgrade', id: string, def: any } | null} */
    let best = null;
    let bestD = layout.buyRange;
    const spot = (kind, id, def) => {
      const d = Math.hypot(x - def.x, z - def.z);
      if (d <= bestD) {
        bestD = d;
        best = { kind, id, def };
      }
    };
    for (const def of layout.wallWeapons) spot('weapon', def.id, def);
    for (const st of layout.perkStations) spot('perk', st.id, st);
    if (layout.mysteryBox) spot('box', 'box', layout.mysteryBox);
    if (layout.upgradeStation) spot('upgrade', 'upgrade', layout.upgradeStation);
    if (layout.grenadeStation) spot('grenade', 'grenade', layout.grenadeStation);
    if (layout.reviveStation) spot('revive', 'revive', layout.reviveStation);
    if (best) return best;
    for (const def of layout.barriers) {
      if (opened.has(def.id)) continue;
      // A un paso de la línea del muro, de cualquiera de sus dos lados
      const d = Math.abs((def.axis === 'x' ? x : z) - def.at);
      if (d <= bestD) {
        bestD = d;
        best = { kind: 'barrier', id: def.id, def };
      }
    }
    return best;
  }

  return { sync, clear, openBarrier, razeHouse, addPowerup, removePowerup, nearest, isActive: () => Boolean(map) };
}
