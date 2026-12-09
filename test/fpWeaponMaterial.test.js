// test/fpWeaponMaterial.test.js
// Arma en mano con material PBR (relieve, metal/rugosidad y mapa de entorno) solo en primera persona: los GLB del arsenal
// traen esos mapas, el material de la mano los usa y el resto del juego (toon) no cambia.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// cocoraAssets.js importa rutas absolutas del cliente ('/shared/...'): se resuelven contra la raíz del repo
register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const fp = await import('../client/js/player/fpWeaponMaterial.js');
const { toToonMaterial, pbrSourceOf } = await import('../client/js/world/cocoraAssets.js');

/** Las 9 armas de fuego del arsenal (tools/import_cc0_weapon.mjs --pbr). */
const FIREARMS = ['makarov', 'revolver_357', 'shotgun_870', 'mp5', 'm4a1', 'ak47', 'awm', 'm249', 'rpg7'];
/** Peso máximo por GLB (KB). El MP5 ya pesaba 381 KB solo con color y malla (dos atlas de 1024): lleva mapas de 256. */
const BUDGET_KB = { default: 400, mp5: 460 };

const weaponPath = (name) => new URL(`../client/assets/models/weapons/${name}.glb`, import.meta.url);

/** Escena de un arma con GLTFLoader (en Node las imágenes se cambian por texturas vacías). */
async function loadWeapon(name) {
  const buf = fs.readFileSync(weaponPath(name));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'node_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  return gltf.scene;
}

test('arsenal: cada arma de fuego trae relieve y metal/rugosidad, dentro del peso', async () => {
  for (const name of FIREARMS) {
    const kb = fs.statSync(weaponPath(name)).size / 1024;
    assert.ok(kb <= (BUDGET_KB[name] ?? BUDGET_KB.default), `${name}: ${kb.toFixed(0)} KB`);
    const scene = await loadWeapon(name);
    const mats = new Set();
    scene.traverse((o) => o.isMesh && mats.add(o.material));
    // El material texturizado del arma (el del atlas de color) lleva los tres mapas
    const textured = [...mats].filter((m) => m.map);
    assert.ok(textured.length > 0, `${name}: sin material con color`);
    for (const m of textured) {
      assert.ok(m.normalMap, `${name}/${m.name}: sin relieve`);
      assert.ok(m.metalnessMap && m.roughnessMap, `${name}/${m.name}: sin metal/rugosidad`);
      // El de primera persona usa los mismos mapas (no los copia) con el mapa de entorno compartido
      const out = fp.fpMaterialFromSource(m);
      assert.equal(out.normalMap, m.normalMap);
      assert.equal(out.metalnessMap, m.metalnessMap);
      assert.equal(out.map, m.map);
      assert.ok(out.envMap?.isDataTexture && out.envMap.mapping === THREE.EquirectangularReflectionMapping);
    }
  }
});

test('mapa de entorno: cielo sobre suelo oscuro y cajas de luz que dejan vetas de brillo', () => {
  const w = 64;
  const h = 32;
  const px = fp.fpEnvironmentPixels(w, h);
  assert.equal(px.length, w * h * 4);
  assert.ok(px.every((v) => Number.isFinite(v) && v >= 0));
  const lum = (i, j) => {
    const o = (j * w + i) * 4;
    return 0.2126 * px[o] + 0.7152 * px[o + 1] + 0.0722 * px[o + 2];
  };
  // Fila 0 = abajo (suelo), última = arriba (cielo)
  assert.ok(lum(0, h - 1) > lum(0, 0) * 4, 'el cielo más claro que el suelo');
  let peak = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) peak = Math.max(peak, lum(i, j));
  assert.ok(peak > 2, `sin cajas de luz (máximo ${peak.toFixed(2)})`);
});

test('primera persona: los toon con datos PBR pasan a PBR, una sola vez y sin tocar el original', () => {
  const steel = toToonMaterial(new THREE.MeshStandardMaterial({ color: '#3a4046', roughness: 0.35, metalness: 0.8 }));
  const plain = toToonMaterial(new THREE.MeshStandardMaterial({ color: '#5b3a1e' })); // sin metal ni mapas: sigue toon
  const a = fp.firstPersonMaterial(steel);
  assert.ok(a?.isMeshStandardMaterial && a.envMap, 'el acero pasa a PBR con entorno');
  assert.equal(a.metalness, 0.8);
  assert.equal(fp.firstPersonMaterial(steel), a, 'caché: el mismo material para todas las copias');
  assert.equal(fp.firstPersonMaterial(a), null, 'uno de primera persona no se vuelve a convertir');
  assert.equal(fp.firstPersonMaterial(plain), null);
  assert.ok(steel.isMeshToonMaterial, 'el toon (tercera persona, suelo) no cambia');
  // Un material con mapas propios no se retiene desde toToonMaterial (solo las armas, al cargar su GLB)
  const withMaps = new THREE.MeshStandardMaterial({ normalMap: new THREE.Texture() });
  assert.equal(pbrSourceOf(toToonMaterial(withMaps)), null);
});

test('primera persona: miras y silenciador con entorno; retícula y vidrios intactos', async () => {
  const body = new THREE.MeshStandardMaterial({ color: '#6e757e', roughness: 0.44, metalness: 0.3 });
  const glassMat = new THREE.MeshBasicMaterial({ transparent: true });
  const tint = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.1 });
  const reticleMat = new THREE.MeshStandardMaterial();
  const optic = new THREE.Group();
  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(), body);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(), glassMat);
  const tinted = new THREE.Mesh(new THREE.PlaneGeometry(), tint);
  const reticle = new THREE.Mesh(new THREE.PlaneGeometry(), reticleMat);
  reticle.userData.isReticle = true;
  optic.add(bodyMesh, glass, tinted, reticle);
  // Montada en el arma de la mano: el cuerpo gana entorno (más oscuro que el del suelo); lo demás queda igual
  fp.applyFirstPersonMaterials(optic, true);
  assert.notEqual(bodyMesh.material, body);
  assert.ok(bodyMesh.material.envMap);
  assert.equal(bodyMesh.material.color.r, body.color.r, 'un material por código conserva su color');
  assert.equal(body.envMap, null, 'el material compartido con el suelo no se toca');
  assert.equal(glass.material, glassMat);
  assert.equal(tinted.material, tint);
  assert.equal(reticle.material, reticleMat);
  // Las piezas GLB (acabados GLB_FINISH de opticModels.js) cambian en mano según su fpLook: el aluminio anodizado y el
  // cuerpo del silenciador, casi negros con más reflejo; el acero, metálico; el material compartido con el suelo no cambia
  const { glbFinishMaterial, GLB_FINISH } = await import('../client/js/player/opticModels.js');
  for (const kind of /** @type {const} */ (['body', 'can', 'steel', 'rubber'])) {
    const glb = glbFinishMaterial(kind, null, 'prueba');
    const shared = { color: glb.color.r, metalness: glb.metalness, env: glb.envMapIntensity };
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), glb);
    fp.applyFirstPersonMaterials(mesh, true);
    const look = GLB_FINISH[kind].fp;
    assert.ok(Math.abs(mesh.material.color.r - shared.color * look.tone) < 1e-6, `${kind}: tono en mano`);
    assert.equal(mesh.material.metalness, look.metalness ?? shared.metalness, `${kind}: metal en mano`);
    assert.equal(mesh.material.envMapIntensity, fp.FP_ENV_INTENSITY * (look.env ?? 1), `${kind}: reflejo del entorno`);
    assert.ok(mesh.material.envMap, `${kind}: con entorno`);
    assert.deepEqual([glb.color.r, glb.metalness, glb.envMapIntensity, glb.envMap], [shared.color, shared.metalness, shared.env, null], `${kind}: el compartido no cambia`);
  }
  assert.ok(GLB_FINISH.body.fp.tone < 0.5 && GLB_FINISH.steel.fp.metalness >= 0.9, 'anodizado casi negro en mano, acero metálico');
  // Un material sin fpLook (aunque se llame como uno GLB) conserva su color
  const named = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: '#6e757e', name: 'optic_x' }));
  const namedColor = named.material.color.r;
  fp.applyFirstPersonMaterials(named, true);
  assert.equal(named.material.color.r, namedColor);
  // Sin `accessory` (cuerpo de un arma procedural) un MeshStandardMaterial no se convierte
  const other = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const before = other.material;
  fp.applyFirstPersonMaterials(other);
  assert.equal(other.material, before);
});

test('shader: los tres retoques encuentran su sitio en el shader estándar de three', () => {
  const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  fp.patchFirstPersonShader(shader);
  assert.match(shader.fragmentShader, /fpLuma/, 'saturación y contraste del color');
  assert.match(shader.fragmentShader, /roughnessFactor = mix\(max\(roughnessFactor/, 'rugosidad del metal y de lo no metálico');
  assert.match(shader.fragmentShader, /iblIrradiance \*=/, 'luz difusa del entorno');
  assert.match(shader.fragmentShader, /radiance \*= mix\(/, 'reflejo del entorno en lo no metálico');
  // El orden importa: la rugosidad se retoca tras leer el metal y antes de la iluminación
  const s = shader.fragmentShader;
  assert.ok(s.indexOf('roughnessFactor = mix(') > s.indexOf('#include <metalnessmap_fragment>'));
  assert.ok(s.indexOf('roughnessFactor = mix(') < s.indexOf('#include <lights_physical_fragment>'));
});

test('calidad baja: sin mapa de entorno y con el metal del modelo (todas las armas en mano, también las que se creen después)', () => {
  const src = (metalness) => new THREE.MeshStandardMaterial({ metalness, roughness: 0.4, normalMap: new THREE.Texture() });
  const before = fp.fpMaterialFromSource(src(1));
  const dielectric = fp.fpMaterialFromSource(src(0.2));
  assert.ok(before.envMap, 'alta: con entorno');
  assert.equal(before.metalness, 1);
  assert.equal(fp.setFirstPersonLowDetail(true), true);
  assert.equal(fp.setFirstPersonLowDetail(true), false, 'sin cambio no recompila');
  assert.equal(before.envMap, null, 'baja: sin entorno (sin USE_ENVMAP ni su muestreo)');
  // El cielo calculado del shader (tarea 9) le da reflejo: el metal se queda como en alta (antes se limitaba a 0.55)
  assert.equal(before.metalness, 1, 'el metal del modelo');
  assert.equal(dielectric.metalness, 0.2, 'lo no metálico no cambia');
  const later = fp.fpMaterialFromSource(src(0.9));
  assert.equal(later.envMap, null, 'los nuevos nacen en calidad baja');
  assert.equal(later.metalness, 0.9);
  // El retoque del shader sigue encontrando su sitio sin mapa de entorno
  const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  fp.patchFirstPersonShader(shader);
  assert.ok(shader.fragmentShader.includes('iblIrradiance *='));
  // Vuelta a alta: entorno y metal originales
  assert.equal(fp.setFirstPersonLowDetail(false), true);
  assert.ok(before.envMap && later.envMap);
  assert.equal(before.metalness, 1);
  assert.equal(later.metalness, 0.9);
  fp.releaseFirstPersonMaterial(later);
  fp.setFirstPersonLowDetail(true);
  assert.ok(later.envMap, 'un material liberado ya no se toca');
  fp.setFirstPersonLowDetail(false);
});
