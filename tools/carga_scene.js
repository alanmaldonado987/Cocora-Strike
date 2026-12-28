// tools/carga_scene.js
/* global window, document */
// La parte que corre en el navegador de tools/capture_cargas.mjs: arma cada mapa con el mundo del juego, lo
// fotografía desde los encuadres de tools/cargas_vistas.mjs y compone la portada (4 mapas en columnas + personajes).

// Columnas de la portada: la ancha (escritorio) y la de la portada angosta, mucho más estrecha
const COLUMN = { wide: { width: 800, height: 1200 }, tall: { width: 480, height: 1600 } };
const columns = new Map(); // mapId -> { wide, tall } (canvas)

export async function buildMap(mapId, seed) {
  const { world, localPlayer } = window.__cocoro;
  world.timeOfDay = 'day';
  world.applyCloudiness('partly', seed);
  if (!(await world.buildFromSeedAsync(seed, mapId))) throw new Error(`no se armó ${mapId}`);
  const { syncRealMaterials } = await import('/js/world/realMaterials.js');
  syncRealMaterials(mapId, 'alta');
  if (localPlayer.avatar?.root) localPlayer.avatar.root.visible = false;
  await new Promise((r) => setTimeout(r, 2500)); // texturas y piezas que llegan aparte
}

/**
 * Un punto [x, altura, z] del encuadre. La altura es sobre el suelo, salvo que el encuadre fije `base` (cubierta del
 * barco, plaza): entonces es sobre esa base.
 */
function point(map, [x, h, z], base) {
  return [x, (base ?? map.getTerrainHeightAt(x, z)) + h, z];
}

/**
 * @param {{ p: number[], t: number[], fov?: number, base?: number, rotated?: boolean, cloud?: string }} view
 *   rotated: coordenadas del Malecón (cx a lo largo del río, cz hacia la ciudad)
 */
export async function render(view, width, height, draw = null) {
  const { THREE, renderer, scene, world, localPlayer } = window.__cocoro;
  const map = world.mapData;
  const R = Math.SQRT1_2;
  const toWorld = ([cx, h, cz]) => (view.rotated ? [(cx - cz) * R, h, (cx + cz) * R] : [cx, h, cz]);
  const cam = new THREE.PerspectiveCamera(view.fov ?? 55, width / height, 0.3, 2500);
  cam.position.set(...point(map, toWorld(view.p), view.base));
  cam.lookAt(...point(map, toWorld(view.t), view.base));
  cam.updateMatrixWorld(true);
  // Las motas sueltas del aire salen como cuadros en una foto fija
  const hidden = [];
  scene.traverse((o) => {
    if (o.isPoints && o.visible) hidden.push(o);
  });
  for (const o of hidden) o.visible = false;

  const at = { x: cam.position.x, y: cam.position.y, z: cam.position.z };
  const settle = () => {
    Object.assign(localPlayer, at);
    if (localPlayer.avatar?.root) localPlayer.avatar.root.visible = false;
    world.viewHeightPx = height;
    world.updateFoliageStreaming?.(at, 0, true);
    world.update(0.016, 12, null, null, at, at);
    world.updateRenderBudget(at, cam, 0.05);
  };
  // La vegetación cercana y el pasto se generan por tandas alrededor del observador
  for (let i = 0; i < 14; i++) {
    settle();
    await new Promise((r) => setTimeout(r, 50));
  }
  // (el pasto se arma con unos milisegundos por cuadro: aquí, hasta acabar)
  const cover = world.groundCover;
  for (let i = 0, before = -1; i < 2000 && (cover?.building || cover?.tiles.size !== before); i++) {
    before = cover?.tiles.size;
    cover?.update(at);
  }
  const prevRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  settle();
  renderer.shadowMap.needsUpdate = true;
  renderer.setRenderTarget(null);
  renderer.render(scene, cam);
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, cam);
  const copy = () => {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    c.getContext('2d').drawImage(renderer.domElement, 0, 0, width, height);
    return c;
  };
  const out = draw ? draw(scene, cam, copy) : copy();
  renderer.setPixelRatio(prevRatio);
  renderer.setSize(prevSize.x, prevSize.y, false);
  for (const o of hidden) o.visible = true;
  return out;
}

/** Copia de `img` a ese tamaño, con el retoque de color del mapa (`filtro` de cargas_vistas.mjs). */
function retouch(img, width, height, filter) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.filter = filter || 'none';
  g.drawImage(img, 0, 0, width, height);
  return c;
}

export async function shot(view, { width, height, quality, filter }) {
  // Se dibuja al 125 % y se reduce: bordes sin dientes
  const big = await render(view, Math.round(width * 1.25), Math.round(height * 1.25));
  return retouch(big, width, height, filter).toDataURL('image/webp', quality);
}

/**
 * La misma vista con cada color de la imagen (`look` de core/postFx.js), con el reescalado y el posproceso del juego.
 * @param {string[]} looks
 * @returns {Promise<string[]>} una imagen por color
 */
export async function shotLooks(view, looks, { width, height, quality }) {
  const { renderer, world } = window.__cocoro;
  const [{ SceneUpscaler }, { createPostFx }, { cineLut }, { REAL, REAL_MAPS }] = await Promise.all(['core/upscaler', 'core/postFx', 'core/cineLook', 'world/realMaterials'].map((m) => import(`/js/${m}.js`)));
  const up = new SceneUpscaler(renderer, { scale: 1, samples: 4 });
  const canvases = await render(view, width, height, (scene, cam, copy) => looks.map((name) => {
    // `cine-` es el filtro de cine sin los materiales realistas (world/realMaterials.js)
    const look = name.replace('-', '');
    REAL.value = name === look && REAL_MAPS.has(world.mapData.mapId) ? 1 : 0;
    if (world.groundCover?.lawn) world.groundCover.group.visible = REAL.value > 0;
    const fx = createPostFx(renderer, { look });
    fx.setLut(cineLut(world.mapData.mapId, world.timeOfDay === 'night'));
    up.setPostFx(fx);
    up.render(scene, cam);
    const c = copy();
    fx.dispose();
    return c;
  }));
  up.dispose();
  return canvases.map((c) => c.toDataURL('image/webp', quality));
}

export async function keepColumns(mapId, wide, tall, filter) {
  const entry = {};
  for (const [kind, view] of Object.entries({ wide, tall })) {
    const { width, height } = COLUMN[kind];
    entry[kind] = retouch(await render(view, width, height), width, height, filter);
  }
  columns.set(mapId, entry);
}

export function columnCount() {
  return columns.size;
}

// ---------------------------------------------------------------- portada

const ORDER = ['cocora', 'malecon_rio', 'pueblo_atomico', 'carguero'];

/** Dibuja `img` llenando el rectángulo (como object-fit: cover). */
function cover(g, img, x, y, w, h) {
  const k = Math.max(w / img.width, h / img.height);
  const sw = w / k;
  const sh = h / k;
  g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

function drawColumns(g, width, height) {
  const col = width / ORDER.length;
  const fade = col * 0.34; // ancho del degradado entre dos mapas
  ORDER.forEach((mapId, i) => {
    const w = Math.ceil(col + fade);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = height;
    const cg = c.getContext('2d');
    cover(cg, columns.get(mapId)[height > width ? 'tall' : 'wide'], 0, 0, w, height);
    if (i > 0) {
      const grad = cg.createLinearGradient(0, 0, fade, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.5, 'rgba(0,0,0,0.5)');
      grad.addColorStop(1, 'rgba(0,0,0,1)');
      cg.globalCompositeOperation = 'destination-in';
      cg.fillStyle = grad;
      cg.fillRect(0, 0, w, height);
    }
    g.drawImage(c, Math.round(i * col - fade / 2), 0);
  });
}

// [personaje, arma, x, z (m), giro, modo, inclinación del arma]. La cámara mira desde +z
const CAST = {
  ancho: [
    ['garra', 'lmg_m60', 0, 1.1, -0.25, 'walk', -0.06],
    ['Petro', 'sniper', -1.75, 0.15, 0.5, 'idle', 0.04],
    ['Uribe', 'assault_rifle', 1.7, 0.2, -0.15, 'sprint', 0],
    ['Abelardo', 'shotgun', -3.4, -0.6, 0.85, 'walk', -0.05],
    ['cunado', 'rocket_launcher', 3.4, -0.5, -0.75, 'walk', 0.06]
  ],
  alto: [
    ['garra', 'lmg_m60', 0, 1.4, -0.2, 'walk', -0.06],
    ['Petro', 'sniper', -0.95, 0.15, 0.5, 'idle', 0.04],
    ['Uribe', 'assault_rifle', 0.95, 0.2, -0.15, 'sprint', 0],
    ['Abelardo', 'shotgun', -1.55, -1.5, 0.7, 'walk', -0.05],
    ['cunado', 'rocket_launcher', 1.55, -1.4, -0.75, 'walk', 0.06]
  ]
};

/** Los personajes sobre fondo transparente, con su sombra en el suelo. */
async function drawCast(width, height, tall) {
  const { THREE } = window.__cocoro;
  const { createVoxelAvatar } = await import('/js/player/avatar.js');
  const { ensureSoldierCharacter } = await import('/js/player/soldierAvatar.js');
  const { MOVE_MODE } = await import('/shared/config.js');
  const cast = CAST[tall ? 'alto' : 'ancho'];
  for (const [character] of cast) await ensureSoldierCharacter(character);

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = window.__cocoro.renderer.outputColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#dfeaff', '#6a5040', 1.5));
  const key = new THREE.DirectionalLight('#ffe2bd', 2.3);
  key.position.set(-3, 4, 5);
  const rim = new THREE.DirectionalLight('#ff9a50', 2.4);
  rim.position.set(4, 3, -4);
  scene.add(key, rim);
  // Encuadre: los pies quedan por encima de la barra de carga y las cabezas por debajo del título
  const cam = new THREE.PerspectiveCamera(tall ? 36 : 30, width / height, 0.1, 100);
  if (tall) {
    cam.position.set(0, 1.55, 10);
    cam.lookAt(0, 1.6, 0);
  } else {
    cam.position.set(0, 1.45, 8.4);
    cam.lookAt(0, 1.45, 0);
  }

  const MODES = { sprint: MOVE_MODE.SPRINT, walk: MOVE_MODE.WALK, idle: MOVE_MODE.IDLE };
  const SPEED = { sprint: 6.2, walk: 1.6, idle: 0 };
  // En pantallas menos anchas que 16:9 (4:3, tabletas) el grupo se junta para que quepan los cinco
  const squeeze = tall ? 1 : Math.min(1, width / height / (16 / 9) + 0.04);
  const avatars = cast.map(([character, weapon, baseX, z, yaw]) => {
    const x = baseX * squeeze;
    const a = createVoxelAvatar('', 0, true, null, character);
    a.root.position.set(x, 0, z);
    a.root.rotation.y = Math.atan2(-x, cam.position.z - z) + yaw;
    a.setWeapon(weapon);
    scene.add(a.root);
    return a;
  });
  await new Promise((r) => setTimeout(r, 1500)); // modelos y armas
  for (let f = 0; f < 200; f++) {
    avatars.forEach((a, i) => {
      const [, weapon, , , , mode, pitch] = cast[i];
      a.animate(f * 0.05, 'ground', weapon, pitch, MODES[mode], 0.05, false, false, false, SPEED[mode], -1);
    });
  }
  renderer.render(scene, cam);

  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const g = out.getContext('2d');
  cam.updateMatrixWorld(true);
  for (const { position: { x, z } } of avatars.map((a) => a.root)) {
    const p = new THREE.Vector3(x, 0, z).project(cam);
    const sx = ((p.x + 1) / 2) * width;
    const sy = ((1 - p.y) / 2) * height;
    const r = (tall ? width * 0.13 : height * 0.11) * (1 + z * 0.08);
    g.save();
    g.translate(sx, sy);
    g.scale(1, 0.24);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
    grad.addColorStop(0, 'rgba(8,4,8,0.75)');
    grad.addColorStop(1, 'rgba(8,4,8,0)');
    g.fillStyle = grad;
    g.fillRect(-r, -r, r * 2, r * 2);
    g.restore();
  }
  g.drawImage(renderer.domElement, 0, 0);
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}

export async function splash({ width, height, quality = 0.84 }) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  drawColumns(g, width, height);
  // Suelo en penumbra bajo los personajes: une los cuatro mapas
  const floor = g.createLinearGradient(0, height * 0.55, 0, height);
  floor.addColorStop(0, 'rgba(14,8,14,0)');
  floor.addColorStop(1, 'rgba(14,8,14,0.8)');
  g.fillStyle = floor;
  g.fillRect(0, height * 0.55, width, height * 0.45);
  g.drawImage(await drawCast(width, height, height > width), 0, 0);
  return c.toDataURL('image/jpeg', quality);
}
