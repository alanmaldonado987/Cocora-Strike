// tools/carga_zombis_scene.js
/* global window, document */
// La parte que corre en el navegador de tools/capture_cargas_zombis.mjs: el Pueblo atómico de noche con zombis y
// personajes del juego combatiendo (tools/cargas_zombis_vistas.mjs), y encima el acabado de la pantalla de carga del
// Modo Zombie: rojo, humo, viñeta y sangre. Las fotos del mapa las toma `render` de tools/carga_scene.js.

import { render } from '/__carga-scene.js';

const LIMB_BONES = { armL: 'LeftForeArm', armR: 'RightForeArm', legL: 'LeftLeg', legR: 'RightLeg' };
let api = null;

export async function prepare(seed, characters) {
  const { world, localPlayer } = window.__cocoro;
  world.timeOfDay = 'night';
  world.applyCloudiness('partly', seed);
  if (!(await world.buildFromSeedAsync(seed, 'pueblo_atomico'))) throw new Error('no se armó el Pueblo atómico');
  world.applyTimeOfDay?.('night');
  const { syncRealMaterials } = await import('/js/world/realMaterials.js');
  syncRealMaterials('pueblo_atomico', 'alta');
  if (localPlayer.avatar?.root) localPlayer.avatar.root.visible = false;
  const [{ createVoxelAvatar }, { ensureSoldierCharacter }, { MOVE_MODE }, { applyZombiePose }] = await Promise.all([
    import('/js/player/avatar.js'), import('/js/player/soldierAvatar.js'), import('/shared/config.js'), import('/js/player/zombiePose.js')
  ]);
  for (const c of characters) await ensureSoldierCharacter(c);
  api = { createVoxelAvatar, MOVE_MODE, applyZombiePose };
  await new Promise((r) => setTimeout(r, 2500)); // texturas y piezas que llegan aparte
}

/** Generador con semilla: la sangre de cada foto sale igual cada vez. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pone el reparto de una escena en el mapa. Cada uno: { c personaje, w arma, en [x, z], mira [x, z], modo, paso (fase
 * del andar), dispara, golpea, sin (extremidades perdidas), agachado }. Un zombi es el que no lleva arma.
 */
async function stage(cast, luces) {
  const { THREE, scene, world } = window.__cocoro;
  const { createVoxelAvatar, MOVE_MODE, applyZombiePose } = api;
  const map = world.mapData;
  const MODES = {
    quieto: [MOVE_MODE.IDLE, 0], anda: [MOVE_MODE.WALK, 1.6], corre: [MOVE_MODE.SPRINT, 6.2],
    agachado: [MOVE_MODE.CROUCH_IDLE, 0], arrastra: [MOVE_MODE.PRONE_CRAWL ?? MOVE_MODE.WALK, 0.9]
  };
  const added = [];
  const avatars = cast.map((d, i) => {
    const zombie = !d.w;
    const a = createVoxelAvatar('', i % 8, false, null, d.c);
    const [x, z] = d.en;
    a.root.position.set(x, map.getTerrainHeightAt(x, z), z);
    a.root.rotation.y = Math.atan2(d.mira[0] - x, d.mira[1] - z);
    a.setWeapon(zombie ? 'fists' : d.w);
    a.setHealth?.(100);
    for (const tag of [a.nameSprite, a.nameTag, a.healthBar, a.label]) if (tag) tag.visible = false;
    scene.add(a.root);
    added.push(a.root);
    return a;
  });
  await new Promise((r) => setTimeout(r, 1800)); // modelos y armas
  const step = 0.05;
  cast.forEach((d, i) => {
    const a = avatars[i];
    const zombie = !d.w;
    const weapon = zombie ? 'fists' : d.w;
    const [mode, speed] = MODES[d.modo || (zombie ? 'corre' : 'quieto')];
    const prone = d.modo === 'arrastra';
    const pose = (f) => a.animate((d.paso ?? i * 0.7) + f * step * 2.2, 'ground', weapon, d.pitch ?? 0, mode, step, false, d.modo === 'agachado', false, speed, -1, null, prone);
    for (let f = 0; f < 60; f++) pose(f);
    if (d.dispara || d.golpea) {
      a.triggerFireEffect(false);
      for (let f = 0; f < (d.golpea ? 4 : 7); f++) pose(60 + f); // el zarpazo a medio camino; el arma, ya arriba y apuntando
    }
    if (zombie) {
      const blade = a.weapons?.fists; // su «arma» es el machete de los jugadores: no lo llevan
      if (blade) blade.visible = false;
      a.root.traverse((o) => {
        if (!o.isBone) return;
        for (const key of d.sin || []) if (o.name === LIMB_BONES[key]) o.scale.setScalar(0.001);
      });
      // De pie andan como en la partida: brazos al frente, no con la guardia del machete (player/zombiePose.js)
      if (!prone) {
        a.root.updateWorldMatrix(true, true);
        applyZombiePose(a.root, { time: i * 1.3, seed: i * 7.1, swipe: d.golpea ? 0.35 : -1 });
      }
    }
    if (d.dispara) {
      const flash = a.weapons?.[weapon]?.userData?.muzzleFlash;
      if (flash) {
        flash.visible = true;
        flash.scale.setScalar((flash.userData.baseScale ?? flash.scale.x) * 1.5);
      }
      // El fogonazo alumbra a quien dispara y a lo que tiene enfrente
      const light = new THREE.PointLight('#ffb35c', 11, 11, 1.6);
      const [x, z] = d.en;
      const k = 1.6 / Math.hypot(d.mira[0] - x, d.mira[1] - z);
      light.position.set(x + (d.mira[0] - x) * k, a.root.position.y + 1.4, z + (d.mira[1] - z) * k);
      scene.add(light);
      added.push(light);
    }
    a.root.updateMatrixWorld(true);
  });
  // Luces de la escena: [x, alto, z, color, fuerza, alcance]
  for (const [x, h, z, color, power, reach] of luces || []) {
    const light = new THREE.PointLight(color, power, reach, 1.4);
    light.position.set(x, map.getTerrainHeightAt(x, z) + h, z);
    scene.add(light);
    added.push(light);
  }
  // La noche del juego es muy cerrada para una foto fija: un relleno frío para que se lean las siluetas
  const fill = new THREE.HemisphereLight('#8fa0c8', '#3a1410', 0.9);
  scene.add(fill);
  added.push(fill);
  return () => {
    for (const o of added) scene.remove(o);
    for (const a of avatars) a.dispose?.();
  };
}

/** Una mancha de sangre: un charco irregular con gotas alrededor y, a veces, chorreando. */
function splat(g, random, x, y, r, drip) {
  g.beginPath();
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = r * (0.62 + random() * 0.55);
    const px = x + Math.cos(a) * k;
    const py = y + Math.sin(a) * k * 0.86;
    if (i) g.lineTo(px, py);
    else g.moveTo(px, py);
  }
  g.fill();
  for (let i = 0; i < 26; i++) {
    const a = random() * Math.PI * 2;
    const d = r * (1 + random() * random() * 3.2);
    g.beginPath();
    g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.03 + random() * 0.13), 0, Math.PI * 2);
    g.fill();
  }
  if (!drip) return;
  for (let i = 0; i < 4; i++) {
    const dx = x + (random() - 0.5) * r * 1.3;
    const w = r * (0.05 + random() * 0.07);
    const len = r * (0.9 + random() * 2.6);
    g.beginPath();
    g.roundRect(dx - w, y, w * 2, len, w);
    g.fill();
    g.beginPath();
    g.arc(dx, y + len, w * 1.5, 0, Math.PI * 2);
    g.fill();
  }
}

/** El acabado: contraste, tinte rojo en las luces, humo, sangre en el lente, viñeta y grano. */
function gore(img, width, height, seed) {
  const random = rng(seed);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.filter = 'contrast(1.22) saturate(0.78) brightness(1.08)';
  g.drawImage(img, 0, 0, width, height);
  g.filter = 'none';
  // Cielo de incendio: rojo arriba, que se apaga hacia el suelo
  g.globalCompositeOperation = 'soft-light';
  const sky = g.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, 'rgba(255,40,20,0.95)');
  sky.addColorStop(0.55, 'rgba(190,30,20,0.55)');
  sky.addColorStop(1, 'rgba(60,10,10,0.6)');
  g.fillStyle = sky;
  g.fillRect(0, 0, width, height);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = 'rgba(255,196,180,1)';
  g.fillRect(0, 0, width, height);
  // Humo que cruza la calle
  g.globalCompositeOperation = 'screen';
  for (let i = 0; i < 9; i++) {
    const x = random() * width;
    const y = height * (0.3 + random() * 0.5);
    const r = width * (0.16 + random() * 0.22);
    const smoke = g.createRadialGradient(x, y, 0, x, y, r);
    smoke.addColorStop(0, `rgba(150,70,60,${0.1 + random() * 0.1})`);
    smoke.addColorStop(1, 'rgba(150,70,60,0)');
    g.fillStyle = smoke;
    g.save();
    g.translate(x, y);
    g.scale(1.9, 0.5);
    g.translate(-x, -y);
    g.fillRect(x - r, y - r, r * 2, r * 2);
    g.restore();
  }
  // Sangre salpicada en el lente, hacia los bordes para no tapar la pelea
  g.globalCompositeOperation = 'source-over';
  const blood = document.createElement('canvas');
  blood.width = width;
  blood.height = height;
  const b = blood.getContext('2d');
  b.fillStyle = '#5c0404';
  b.filter = 'blur(1.2px)'; // un solo desenfoque para toda la capa: bordes de líquido, no de recorte
  const spots = 7 + Math.floor(random() * 4);
  for (let i = 0; i < spots; i++) {
    const side = random() < 0.5 ? random() * 0.13 : 1 - random() * 0.13;
    const top = random() < 0.55;
    const x = (top ? random() : side) * width;
    const y = (top ? random() * 0.07 : 0.08 + random() * 0.8) * height;
    splat(b, random, x, y, height * (0.016 + random() * random() * 0.06), top || random() < 0.4);
  }
  b.filter = 'none';
  // Brillo húmedo: una pasada más clara, corrida hacia arriba, solo dentro de la sangre
  b.globalCompositeOperation = 'source-atop';
  const wet = b.createLinearGradient(0, 0, 0, height);
  wet.addColorStop(0, 'rgba(170,16,12,0.5)');
  wet.addColorStop(1, 'rgba(40,0,0,0.55)');
  b.fillStyle = wet;
  b.fillRect(0, 0, width, height);
  g.globalAlpha = 0.9;
  g.drawImage(blood, 0, 0);
  g.globalAlpha = 1;
  // Viñeta
  const vig = g.createRadialGradient(width / 2, height * 0.52, height * 0.3, width / 2, height * 0.52, height * 0.98);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(0.7, 'rgba(20,0,0,0.5)');
  vig.addColorStop(1, 'rgba(6,0,0,0.94)');
  g.fillStyle = vig;
  g.fillRect(0, 0, width, height);
  // Grano
  const noise = document.createElement('canvas');
  noise.width = 256;
  noise.height = 256;
  const ng = noise.getContext('2d');
  const data = ng.createImageData(256, 256);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = Math.floor(random() * 255);
    data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
    data.data[i + 3] = 26;
  }
  ng.putImageData(data, 0, 0);
  g.globalCompositeOperation = 'overlay';
  g.fillStyle = g.createPattern(noise, 'repeat');
  g.fillRect(0, 0, width, height);
  return c;
}

/**
 * Una foto: `escena` es { vista, reparto, luces } de tools/cargas_zombis_vistas.mjs.
 * @returns {Promise<string>} la imagen como data URL
 */
export async function shot(escena, { width, height, quality, seed, crudo = false }) {
  const clear = await stage(escena.reparto, escena.luces);
  try {
    // Se dibuja al 125 % y se reduce: bordes sin dientes
    const big = await render(escena.vista, Math.round(width * 1.25), Math.round(height * 1.25));
    if (crudo) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      c.getContext('2d').drawImage(big, 0, 0, width, height);
      return c.toDataURL('image/webp', quality);
    }
    return gore(big, width, height, seed).toDataURL('image/webp', quality);
  } finally {
    clear();
  }
}
