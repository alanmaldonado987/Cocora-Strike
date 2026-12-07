// tools/splash_scene.js
/* global window, document */
// Compone y captura el arte de la pantalla de carga (client/assets/ui/splash.jpg) con los modelos reales del juego.
// Escena de acción al anochecer frente al monumento COCORA, con el árbol de Navidad gigante iluminado detrás: los
// personajes nuevos (La garra, Petro, Uribe y Abelardo)
// cargan hacia la cámara entre fogatas, humo y chispas, y un soldado de espaldas en primer plano les dispara.
// Lo sirve tools/capture_splash.mjs; desde la consola de http://localhost:3002/?debug (cuando el juego ya cargó):
//   await import('/__splash-scene.js').then((m) => m.captureSplash())
// captureSplash({ preview: true }) guarda una prueba en meshy_output/splash-preview.jpg, sin tocar la del juego.

// [personaje, arma, dx, dz (m desde el monumento), giro extra, modo, inclinación del arma]
const CAST = [
  ['garra', 'assault_rifle', -0.2, 6.0, 0.12, 'sprint', 0],
  ['Petro', 'lmg_m60', -2.35, 4.6, 0.6, 'walk', -0.04],
  ['Uribe', 'shotgun', 1.9, 4.4, 0.35, 'walk', -0.02],
  ['Abelardo', 'sniper', -4.3, 2.9, 0.75, 'idle', 0.02],
  ['selva', 'rocket_launcher', 3.9, 2.6, 0.2, 'idle', 0.08]
];
// Soldado de espaldas en primer plano (a la derecha), disparando hacia el grupo
const SHOOTER = { character: 'oficial', weapon: 'assault_rifle', dx: 2.05, dz: 7.6 };
// Árbol de Navidad gigante (el de la plaza de Salento) detrás del monumento, con sus luces encendidas y la estrella
// brillando contra el cielo: dx, dz (m desde el monumento), escala (1 = los 100 m del juego) y giro
const TREE = { dx: -8.5, dz: -62, scale: 0.47, rotY: 0.6 };
// Fogatas: [dx, dz, tamaño]
const FIRES =[[-5.6, 4.4, 1.3], [-2.9, 1.4, 1.0], [5.4, 4.0, 1.2], [1.1, 1.0, 0.8], [6.4, 1.2, 0.9], [-6.9, 1.6, 1.0]];

/** Textura radial (suave) para fuego, humo y chispas. */
function radialTexture(THREE, stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Semilla fija: la composición sale igual cada vez. */
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export async function captureSplash({ width = 1920, height = 1080, quality = 0.88, preview = false, tree: treeOpt = TREE } = {}) {
  const { THREE, renderer, scene, world, localPlayer } = window.__cocoro;
  const { createVoxelAvatar } = await import('/js/player/avatar.js');
  const { createCocoraModel } = await import('/js/world/cocoraAssets.js');
  const { MOVE_MODE } = await import('/shared/config.js');
  const map = world.mapData;
  const mon = map.cocoraMonument;
  const cx = mon.x + 1.5;
  const ground = (x, z) => map.getGroundHeightAt(x, z, mon.y + 3);
  const rand = rng(20261202);

  const cam = new THREE.PerspectiveCamera(42, width / height, 0.1, 1500);
  cam.position.set(cx + 0.3, mon.y + 1.15, mon.z + 10.6);
  cam.lookAt(cx - 0.1, mon.y + 2.0, mon.z);

  const added = [];
  const addToScene = (o) => {
    scene.add(o);
    added.push(o);
    return o;
  };

  // --- Personajes ---
  const avatars = CAST.map(([character, weapon, dx, dz, yaw]) => {
    const a = createVoxelAvatar('', 0, true, null, character);
    const x = cx + dx;
    const z = mon.z + dz;
    a.root.position.set(x, ground(x, z), z);
    a.root.rotation.y = Math.atan2(cam.position.x - x, cam.position.z - z) + yaw;
    a.setWeapon(weapon);
    addToScene(a.root);
    return a;
  });
  const shooter = createVoxelAvatar('', 1, true, null, SHOOTER.character);
  {
    const x = cx + SHOOTER.dx;
    const z = mon.z + SHOOTER.dz;
    // A la altura de la plaza del monumento (el terreno de alrededor está más bajo)
    shooter.root.position.set(x, Math.max(ground(x, z), avatars[0].root.position.y), z);
    // De espaldas a la cámara, apuntando al centro del grupo
    shooter.root.rotation.y = Math.atan2(cx - 1.2 - x, mon.z + 4.6 - z) + 0.6;
    shooter.setWeapon(SHOOTER.weapon);
    addToScene(shooter.root);
  }
  const MODES = { sprint: MOVE_MODE.SPRINT, walk: MOVE_MODE.WALK, idle: MOVE_MODE.IDLE };
  const SPEED = { sprint: 6.2, walk: 1.6, idle: 0 };
  for (let f = 0; f < 200; f++) {
    avatars.forEach((a, i) => {
      const [, weapon, , , , mode, pitch] = CAST[i];
      a.animate(f * 0.05, 'ground', weapon, pitch, MODES[mode], 0.05, false, false, false, SPEED[mode], -1);
    });
    shooter.animate(0, 'ground', SHOOTER.weapon, 0.02, MOVE_MODE.IDLE, 0.05, false, false, false, 0, -1);
  }

  // --- Árbol de Navidad detrás del monumento (sin la niebla del atardecer: sus luces se ven de lejos) ---
  const xmas = treeOpt && createCocoraModel('era_arbol_navidad');
  if (xmas) {
    const x = cx + treeOpt.dx;
    const z = mon.z + treeOpt.dz;
    xmas.position.set(x, ground(x, z), z);
    xmas.scale.multiplyScalar(treeOpt.scale);
    xmas.rotation.y = treeOpt.rotY ?? 0;
    xmas.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const own = mats.map((m) => {
        const c = m.clone();
        c.fog = false;
        // Las luces de colores, más intensas que en el juego (es de noche)
        if (/Luz_navidad/.test(m.name)) c.emissiveIntensity = Math.max(2.2, m.emissiveIntensity * 1.6);
        return c;
      });
      o.material = Array.isArray(o.material) ? own : own[0];
    });
    addToScene(xmas);
    xmas.updateMatrixWorld(true);
    // Resplandor de la estrella de la cúspide
    let star = null;
    xmas.traverse((o) => {
      if (!star && /^Estrella_principal/.test(o.name)) star = o;
    });
    if (star) {
      const p = star.getWorldPosition(new THREE.Vector3());
      const glowTex = radialTexture(THREE, [[0, 'rgba(255,255,235,1)'], [0.2, 'rgba(255,225,140,0.85)'], [0.55, 'rgba(255,180,60,0.3)'], [1, 'rgba(255,150,40,0)']]);
      const glow = addToScene(new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
      glow.position.copy(p);
      glow.scale.setScalar(9 * treeOpt.scale * 2);
    }
    // Un poco de luz cálida sobre el follaje (las luces del árbol)
    const tl = addToScene(new THREE.PointLight('#ffd08a', 60, 60 * treeOpt.scale * 2, 1.2));
    tl.position.set(x, ground(x, z) + 40 * treeOpt.scale, z + 25 * treeOpt.scale);
  }

  // --- Fuego, humo y chispas ---
  const fireTex = radialTexture(THREE, [[0, 'rgba(255,250,220,1)'], [0.18, 'rgba(255,196,80,0.95)'], [0.45, 'rgba(255,96,20,0.55)'], [1, 'rgba(120,20,0,0)']]);
  const smokeTex = radialTexture(THREE, [[0, 'rgba(40,32,30,0.75)'], [0.55, 'rgba(30,24,24,0.35)'], [1, 'rgba(20,16,16,0)']]);
  const sparkTex = radialTexture(THREE, [[0, 'rgba(255,255,230,1)'], [0.3, 'rgba(255,170,60,0.9)'], [1, 'rgba(255,80,0,0)']]);
  const sprite = (tex, color, opacity, blending) => new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, color, transparent: true, opacity, depthWrite: false, blending, fog: false
  }));
  for (const [dx, dz, size] of FIRES) {
    const x = cx + dx;
    const z = mon.z + dz;
    const g = new THREE.Group();
    g.position.set(x, ground(x, z), z);
    // Lenguas de fuego apiladas, más estrechas arriba
    for (let k = 0; k < 14; k++) {
      const s = sprite(fireTex, new THREE.Color().setHSL(0.06 + rand() * 0.05, 1, 0.55 + rand() * 0.15), 0.9, THREE.AdditiveBlending);
      const h = rand();
      s.position.set((rand() - 0.5) * size * (1 - h * 0.6), 0.25 + h * size * 1.7, (rand() - 0.5) * size * 0.6);
      s.scale.setScalar(size * (1.4 - h * 0.9) * (0.7 + rand() * 0.5));
      g.add(s);
    }
    // Humo que sube
    for (let k = 0; k < 9; k++) {
      const s = sprite(smokeTex, 0xffffff, 0.55, THREE.NormalBlending);
      const h = rand();
      s.position.set((rand() - 0.5) * size * 1.5 + h * 1.2, size * 1.6 + h * size * 5, (rand() - 0.5) * size);
      s.scale.setScalar(size * (2.2 + h * 3.5));
      s.renderOrder = -1;
      g.add(s);
    }
    const light = new THREE.PointLight('#ff7a2a', 5 * size, 6 * size, 2);
    light.position.set(0, size * 0.9, 0);
    g.add(light);
    addToScene(g);
  }
  // Chispas y brasas flotando en el aire, entre la cámara y el monumento
  for (let k = 0; k < 260; k++) {
    const s = sprite(sparkTex, 0xffffff, 0.6 + rand() * 0.4, THREE.AdditiveBlending);
    const d = 3 + rand() * 11;
    s.position.set(cx + (rand() - 0.5) * 14, mon.y + 0.3 + rand() * 5, mon.z + d * 0.75);
    s.scale.setScalar(0.035 + rand() * 0.07);
    addToScene(s);
  }

  // --- Luz de atardecer en llamas (se restaura al terminar) ---
  const saved = [];
  const remember = (obj, keys) => saved.push([obj, Object.fromEntries(keys.map((k) => [k, obj[k]?.clone?.() ?? obj[k]]))]);
  scene.traverse((o) => {
    if (o.isDirectionalLight) {
      remember(o, ['intensity', 'color']);
      // Valores fijos (no proporcionales): la hora del día del lobby cambia y la portada debe salir siempre igual
      o.intensity = 0.62;
      o.color.set('#ff9b5c');
    } else if (o.isHemisphereLight) {
      remember(o, ['intensity', 'color', 'groundColor']);
      o.intensity = 0.41;
      o.color.set('#8a6a8c');
      o.groundColor.set('#3a2418');
    }
  });
  remember(scene, ['background']);
  // El paisaje lejano del horizonte (client/js/world/horizonLandscape.js) se dibujaría encima del cielo del atardecer
  if (world.horizonLandscape) {
    remember(world.horizonLandscape, ['visible']);
    world.horizonLandscape.visible = false;
  }
  scene.background = new THREE.Color('#2b1a24');
  // Cielo de atardecer en llamas: cúpula con degradado delante de la del juego (que es de día)
  {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#120c1c');
    grd.addColorStop(0.38, '#3a1d2c');
    grd.addColorStop(0.5, '#8a3a22');
    grd.addColorStop(0.56, '#d9732e');
    grd.addColorStop(0.62, '#5a2a20');
    grd.addColorStop(1, '#1a1014');
    g.fillStyle = grd;
    g.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const dome = addToScene(new THREE.Mesh(
      new THREE.SphereGeometry(260, 32, 24),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false })
    ));
    dome.position.copy(cam.position);
    dome.renderOrder = -10;
  }
  if (scene.fog) {
    remember(scene.fog, ['color', 'density']);
    scene.fog.color.set('#4a2a22');
    scene.fog.density = 0.012;
  }
  const rim = addToScene(new THREE.PointLight('#ff9a50', 10, 9, 2));
  rim.position.set(cx, mon.y + 2.6, mon.z + 3.2);
  const key = addToScene(new THREE.PointLight('#ffe0c0', 8, 8, 2));
  key.position.set(cam.position.x - 2.5, cam.position.y + 2.2, cam.position.z - 1.5);

  // La vegetación cercana se genera alrededor del jugador: se lo lleva junto a la cámara
  localPlayer.x = cam.position.x;
  localPlayer.y = cam.position.y;
  localPlayer.z = cam.position.z;
  for (let i = 0; i < 6; i++) {
    world.updateRenderBudget?.(localPlayer, cam, 0.05);
    await new Promise((r) => setTimeout(r, 60));
  }

  // Fogonazo del soldado de primer plano y de la ametralladora de Petro
  const flashTex = radialTexture(THREE, [[0, 'rgba(255,255,240,1)'], [0.25, 'rgba(255,220,120,0.95)'], [0.6, 'rgba(255,130,30,0.45)'], [1, 'rgba(255,80,0,0)']]);
  for (const [a, size] of [[shooter, 1.3], [avatars[1], 0.7]]) {
    a.root.updateMatrixWorld(true);
    a.triggerFireEffect();
    const p = a.getMuzzleWorldPosition(new THREE.Vector3());
    if (!p) continue;
    const f = addToScene(sprite(flashTex, 0xffffff, 1, THREE.AdditiveBlending));
    f.position.copy(p);
    f.scale.setScalar(size);
    const l = addToScene(new THREE.PointLight('#ffc070', 9 * size, 5, 2));
    l.position.copy(p);
  }

  const prevRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.render(scene, cam);
  const blob = await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', quality));
  renderer.setPixelRatio(prevRatio);
  renderer.setSize(prevSize.x, prevSize.y, false);
  for (const o of added) o.removeFromParent();
  for (const [obj, vals] of saved) for (const [k, v] of Object.entries(vals)) obj[k] = v;

  const res = await fetch(preview ? '/__splash?name=preview' : '/__splash', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
  return res.json();
}

/**
 * Fondo del lobby (client/assets/ui/lobby_bg.jpg): el valle con el monumento COCORA en la colina, enmarcado por
 * palmas de cera, sin personajes (el lobby dibuja encima, en 3D, el personaje elegido).
 */
export async function captureLobbyBackground({ width = 1920, height = 1080, quality = 0.85 } = {}) {
  const { THREE, renderer, scene, world, localPlayer } = window.__cocoro;
  const map = world.mapData;
  const mon = map.cocoraMonument;
  const cam = new THREE.PerspectiveCamera(55, width / height, 0.1, 1500);
  const px = mon.x + 22;
  const pz = mon.z + 46;
  cam.position.set(px, map.getTerrainHeightAt(px, pz) + 5, pz);
  cam.lookAt(mon.x - 2, mon.y + 2, mon.z);
  localPlayer.x = px;
  localPlayer.y = cam.position.y;
  localPlayer.z = pz;
  for (let i = 0; i < 8; i++) {
    world.updateRenderBudget?.(localPlayer, cam, 0.05);
    await new Promise((r) => setTimeout(r, 60));
  }
  const prevRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.render(scene, cam);
  const blob = await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', quality));
  renderer.setPixelRatio(prevRatio);
  renderer.setSize(prevSize.x, prevSize.y, false);
  const res = await fetch('/__splash?name=lobby_bg', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
  return res.json();
}
