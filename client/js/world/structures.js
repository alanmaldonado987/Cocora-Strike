// client/js/world/structures.js
// Estructuras y POIs: casas coloniales, puentes, monumento COCORA, helicóptero siniestrado, fusión estática de
// geometrías por material, puertas interactivas/destructibles y ventanas rompibles.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildAH64ApacheWreckSite } from '/Modelos%203D/ah64Wreck.js';
import { isSharedArmasV1Geometry } from '/Modelos%203D/armasV1.js';
import { isSharedAircraftGeometry } from '/Modelos%203D/avionesShared.js';
import {
  MODEL_TEX,
  applyArchitecturalBoxUVs,
  getColonialHouseMaterials,
  buildColonialRoofTilesGeo,
  buildColonialGablesGeo,
  buildColonialRailingGeo,
  buildExternalCocoraSignGroup
} from '/Modelos%203D/cocoraModels.js';
import { createCelToonMaterial, perturbGeometry } from './materials.js';
import { buildCorniceRingGeometry } from './corniceGeometry.js';
import { buildHouseInteriorArchitecture } from './cocoraInteriors.js';
import { createEraModel } from './eventModels.js';
import { buildFittedWindowGroup, getLoadedDoorPrototypes } from './openingsAssets.js';
import { WindowBatcher } from './windowBatch.js';
import { DoorBatcher } from './doorBatch.js';
import {
  consolidationKey,
  getConsolidatedMaterial,
  consolidatedAttributeNames,
  bakeMaterialAttributes
} from './materialConsolidation.js';
import { HOUSE_GLASS_STYLE } from '/shared/map/destructibleHouses.js';
import { createFallenSoldier, isSoldierModelReady } from '../player/soldierAvatar.js';

/**
 * Funde las mallas de un grupo por material, en coordenadas del propio grupo (para piezas que se animan juntas,
 * como el rotor del helicóptero estrellado: una llamada de dibujo por material en vez de una por pieza).
 * Solo funde materiales simples y opacos con atributos compatibles; el resto queda igual.
 * @param {THREE.Object3D} root
 */
export function mergeSubtreeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  root.traverse((o) => {
    if (o === root || !o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || o.material?.transparent) return;
    const g = o.geometry;
    const names = Object.keys(g.attributes).sort().join(',');
    const key = `${o.material.uuid}|${names}|${o.castShadow}|${o.receiveShadow}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { material: o.material, meshes: [], cast: o.castShadow, receive: o.receiveShadow }));
    b.meshes.push(o);
  });
  const rel = new THREE.Matrix4();
  for (const b of buckets.values()) {
    if (b.meshes.length < 2) continue;
    const parts = b.meshes.map((m) => {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      rel.multiplyMatrices(inv, m.matrixWorld);
      g.applyMatrix4(rel);
      return g;
    });
    const merged = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, b.material);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    for (const m of b.meshes) m.removeFromParent();
    root.add(mesh);
  }
  // Grupos que quedaron vacíos
  for (let i = root.children.length - 1; i >= 0; i--) {
    const ch = root.children[i];
    let hasMesh = false;
    ch.traverse((o) => { if (o.isMesh) hasMesh = true; });
    if (!hasMesh && !ch.isMesh) ch.removeFromParent();
  }
}

function zocaloOrBeamMat(beamMat) {
  return beamMat;
}

export const structureMethods = {
  buildCocoraMonument(mon, stoneMat) {
    const signGroup = buildExternalCocoraSignGroup(mon, stoneMat);
    if (signGroup) this.structuresGroup.add(signGroup);
  },

  buildCrashedHelicopter(wreck) {
    this.heliAnimState = buildAH64ApacheWreckSite(
      wreck,
      this.structuresGroup,
      this.addLightAnchor.bind(this)
    );
    // Los militares caídos del mapa anterior (comparten geometría con los avatares: se quitan sin liberar)
    for (const s of this.fallenSoldiers || []) s.removeFromParent();
    this.fallenSoldiers = null;
  },

  /**
   * Militares caídos junto al helicóptero estrellado (map.helicopterWreck.fallen). Se ponen cuando el modelo del
   * soldado ya cargó; hasta entonces el mundo lo vuelve a intentar en cada fotograma.
   */
  placeFallenSoldiers(wreck) {
    if (!isSoldierModelReady()) return;
    this.fallenSoldiers = wreck.fallen.map((f, i) => {
      const s = createFallenSoldier(i);
      if (!s) return null;
      s.position.set(f.x, f.y, f.z);
      s.rotation.y = f.yaw;
      s.updateMatrixWorld(true);
      // Tendidos y quietos: ni el cuerpo ni sus huesos vuelven a moverse
      s.traverse((o) => {
        o.matrixAutoUpdate = false;
      });
      // En la escena, no en structuresGroup: comparte geometría y esqueleto con los avatares y no se libera con el mapa
      this.scene.add(s);
      return s;
    }).filter(Boolean);
  },

  /** Igual que buildRealisticStructuresAndPOIsSteps, de corrido. */
  buildRealisticStructuresAndPOIs(map) {
    const steps = this.buildRealisticStructuresAndPOIsSteps(map);
    while (!steps.next().done);
  },

  /** Estructuras del mapa como generador: cede entre secciones y cada 3 edificios (era ~1.6 s seguidos). */
  *buildRealisticStructuresAndPOIsSteps(map) {
    const stoneMat = createCelToonMaterial({ map: MODEL_TEX.stone([1.8, 1.8], 3), color: '#a8b0bc' });
    const darkStoneMat = createCelToonMaterial({ map: MODEL_TEX.rockDiffuse(), color: '#6b7585' });
    const ruinStoneMat = createCelToonMaterial({ map: MODEL_TEX.stone([1.6, 1.6], 7), color: '#8f9aa6' });
    const doorWoodMat = createCelToonMaterial({ map: MODEL_TEX.cedarPlanks([1.2, 1.8]), color: '#a8683a' });
    const beamMat = createCelToonMaterial({ map: MODEL_TEX.cedarPlanks([1.5, 1.0]), color: '#6e4628' });
    const clayRoofMat = createCelToonMaterial({ map: MODEL_TEX.clayRoofTiles([2.0, 2.0]), color: '#e26c40' });
    const goldMat = createCelToonMaterial({ color: '#facc15' }, 0.35);
    const CM = getColonialHouseMaterials();
    for (const sharedMat of Object.values(CM)) {
      if (sharedMat && sharedMat.isMaterial) this.sharedMaterials.add(sharedMat);
    }
    const crystalMat = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#f59e0b',
      emissiveIntensity: 0.9,
      roughness: 0.2
    });

    // Monumento "COCORA" con Cóndor en la colina y Helicóptero UH-1 Militar Estrellado ("Modelos 3D/")
    this.buildCocoraMonument(map.cocoraMonument, stoneMat);
    this.buildCrashedHelicopter(map.helicopterWreck);

    // La Plaza de Salento tiene el árbol de Navidad gigante (map.christmasTree): se dibuja con las edificaciones de
    // época (addEraStructures) y lo anima updateChristmasTree

    // Los puentes son modelos de "Modelos 3D/Elementos 3D/Puentes": se dibujan con las edificaciones de época
    // (map.eraStructures, addEraStructures)

    // Cuevas Rocosas Explorables
    const caveRockGeo = perturbGeometry(new THREE.DodecahedronGeometry(1.0, 1), 0.22, 141);
    yield;
    for (const cv of map.caves || []) {
      const g = new THREE.Group();
      g.position.set(cv.x, cv.floorY, cv.z);
      g.rotation.y = cv.yaw;

      const halfW = cv.width * 0.5;
      const halfL = cv.length * 0.5;

      for (let lz = -halfL; lz <= halfL; lz += 2.3) {
        for (const side of [-1, 1]) {
          const wallRock = new THREE.Mesh(caveRockGeo.clone(), darkStoneMat);
          wallRock.scale.set(1.9, 3.6, 2.1);
          wallRock.position.set(side * (halfW + 1.15), 2.3, lz);
          wallRock.rotation.y = lz * 0.5 + side;
          wallRock.castShadow = true;
          wallRock.receiveShadow = true;
          g.add(wallRock);
        }
      }
      for (let lx = -halfW - 0.8; lx <= halfW + 0.8; lx += 2.2) {
        const backRock = new THREE.Mesh(caveRockGeo.clone(), darkStoneMat);
        backRock.scale.set(2.2, 4.0, 2.2);
        backRock.position.set(lx, 2.6, -halfL - 1.1);
        backRock.castShadow = true;
        g.add(backRock);
      }

      const vaultThick = cv.roofTopY - (cv.floorY + cv.clearanceH);
      const roofBlock = new THREE.Mesh(
        new THREE.BoxGeometry(cv.width + 3.4, vaultThick, cv.length + 2.4),
        darkStoneMat
      );
      roofBlock.position.set(0, cv.clearanceH + vaultThick * 0.5, -0.3);
      roofBlock.castShadow = true;
      roofBlock.receiveShadow = true;
      g.add(roofBlock);

      for (const side of [-1, 1]) {
        const archPillar = new THREE.Mesh(caveRockGeo.clone(), stoneMat);
        archPillar.scale.set(1.6, 3.2, 1.7);
        archPillar.position.set(side * (halfW + 0.6), 2.2, halfL + 0.6);
        archPillar.castShadow = true;
        g.add(archPillar);
      }
      const archCrown = new THREE.Mesh(caveRockGeo.clone(), stoneMat);
      archCrown.scale.set(halfW + 2.4, 2.1, 2.4);
      archCrown.position.set(0, cv.clearanceH + 1.5, halfL + 0.4);
      g.add(archCrown);

      for (const [sx, sz] of [[-1.8, -2.5], [2.1, 0.5], [-0.5, -5.2], [1.6, 3.2]]) {
        const stal = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.95, 6), stoneMat);
        stal.rotation.x = Math.PI;
        stal.position.set(sx, cv.clearanceH - 0.42, sz);
        g.add(stal);
      }

      for (const [cxOff, czOff] of [[-halfW + 0.45, -2.2], [halfW - 0.45, 1.8]]) {
        const crys = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), crystalMat);
        crys.scale.set(0.7, 1.6, 0.7);
        crys.position.set(cxOff, 0.55, czOff);
        g.add(crys);
      }
      this.addLightAnchor(g, '#fbbf24', 1.45, 18, 1.6, 0, 2.9, -1.2);

      this.structuresGroup.add(g);
    }

    // Casas Destruidas / En Ruinas
    yield;
    for (const rh of map.ruinedHouses || []) {
      const g = new THREE.Group();
      const foundH = Math.max(0.6, rh.floorY - rh.minGroundY);
      const found = new THREE.Mesh(new THREE.BoxGeometry(rh.w + 0.6, foundH, rh.d + 0.6), ruinStoneMat);
      found.position.set(rh.x, rh.floorY - foundH * 0.5, rh.z);
      found.castShadow = true;
      found.receiveShadow = true;
      g.add(found);
      // Las ruinas son el modelo de Unity (edificación de época): aquí solo va el cimiento
      if (rh.glb) {
        this.structuresGroup.add(g);
        continue;
      }

      const weatheredWall = createCelToonMaterial({ map: MODEL_TEX.baharequePlaster([1.6, 1.6]), color: '#dad6ce' });
      const addBrokenWall = (wx, wz, sx, sy, sz) => {
        const wy = rh.floorY + sy * 0.5;
        const m = new THREE.Mesh(
          applyArchitecturalBoxUVs(new THREE.BoxGeometry(sx, sy, sz), wx, wy, wz, 2.2, 2.2),
          weatheredWall
        );
        m.position.set(wx, wy, wz);
        m.castShadow = true;
        m.receiveShadow = true;
        g.add(m);
      };

      addBrokenWall(rh.x - rh.w * 0.25 - 0.5, rh.z + rh.d * 0.5, rh.w * 0.5 - 1.1, 1.85, 0.30);
      addBrokenWall(rh.x + rh.w * 0.25 + 0.6, rh.z + rh.d * 0.5, rh.w * 0.5 - 1.2, 1.15, 0.30);
      addBrokenWall(rh.x - rh.w * 0.18, rh.z - rh.d * 0.5, rh.w * 0.62, 1.35, 0.30);
      addBrokenWall(rh.x - rh.w * 0.5, rh.z - 0.6, 0.30, 2.15, rh.d * 0.62);
      addBrokenWall(rh.x + rh.w * 0.5, rh.z + 0.8, 0.30, 1.05, rh.d * 0.58);

      const collapsedRoof = new THREE.Mesh(new THREE.BoxGeometry(rh.w * 0.44, 0.16, rh.d * 0.48), clayRoofMat);
      collapsedRoof.position.set(rh.x - rh.w * 0.24, rh.floorY + 1.75, rh.z - rh.d * 0.18);
      collapsedRoof.rotation.set(0.28, 0.08, -0.36);
      collapsedRoof.castShadow = true;
      g.add(collapsedRoof);

      for (const [bx, bz, rzAng] of [[-1.5, 1.2, 0.52], [0.8, -1.5, -0.44], [2.0, 1.8, 0.68]]) {
        const brokenBeam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 3.6), beamMat);
        brokenBeam.position.set(rh.x + bx, rh.floorY + 0.85, rh.z + bz);
        brokenBeam.rotation.set(0.38, rzAng, 0.25);
        g.add(brokenBeam);
      }

      const rubble = new THREE.Mesh(caveRockGeo.clone(), ruinStoneMat);
      rubble.scale.set(1.3, 0.75, 1.15);
      rubble.position.set(rh.x + 2.1, rh.floorY + 0.42, rh.z - 1.15);
      rubble.castShadow = true;
      g.add(rubble);

      this.structuresGroup.add(g);
    }
    caveRockGeo.dispose();

    // Ruinas Precolombinas
    yield;
    for (const r of map.ruins) {
      const g = new THREE.Group();
      const platform = new THREE.Mesh(new THREE.CylinderGeometry(10.8, 11.8, 3.0, 12), ruinStoneMat);
      platform.position.set(r.x, r.y - 1.5, r.z);
      platform.receiveShadow = true;
      const altar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.15, 2.2), stoneMat);
      altar.position.set(r.x, r.y + 0.57, r.z);
      altar.castShadow = true;
      g.add(platform, altar);

      for (const p of r.pillars) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.56, p.h, 10), ruinStoneMat);
        col.position.set(p.x, p.y + p.h * 0.5, p.z);
        col.castShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.28, 1.25), stoneMat);
        cap.position.set(p.x, p.y + p.h + 0.12, p.z);
        g.add(col, cap);
      }
      this.structuresGroup.add(g);
    }

    // Casas Coloniales Reparadas ("Modelos 3D/": tejas 3D con computeVertexNormals() + luz cálida y ventanas con cristal transparente real)
    let warmHouseLights = 0;
    yield;
    let builtSinceYield = 0;
    for (const b of map.buildings) {
      if (++builtSinceYield % 3 === 0) yield;
      const g = new THREE.Group();
      const foundH = Math.max(0.8, b.floorY - b.minGroundY);
      const foundation = new THREE.Mesh(
        applyArchitecturalBoxUVs(new THREE.BoxGeometry(b.w + 0.72, foundH, b.d + 0.72), b.x, b.floorY - foundH * 0.5, b.z, 2.4, 2.4),
        CM.stoneFoundation
      );
      foundation.position.set(b.x, b.floorY - foundH * 0.5, b.z);
      foundation.castShadow = true;
      foundation.receiveShadow = true;
      const groundFloor = new THREE.Mesh(
        applyArchitecturalBoxUVs(new THREE.BoxGeometry(b.w - 0.06, 0.06, b.d - 0.06), b.x, b.floorY + 0.01, b.z, 2.0, 2.0),
        CM.woodDeck
      );
      groundFloor.position.set(b.x, b.floorY + 0.01, b.z);
      groundFloor.receiveShadow = true;
      g.add(foundation, groundFloor);

      if (b.kind === 'mirador') {
        for (const [px, pz] of [[-4.2, -4.2], [4.2, -4.2], [-4.2, 4.2], [4.2, 4.2]]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, b.wallH, 10), CM.woodBeam);
          post.position.set(b.x + px, b.floorY + b.wallH * 0.5, b.z + pz);
          post.castShadow = true;
          g.add(post);
        }
        const roof = new THREE.Mesh(new THREE.ConeGeometry(7.6, 2.2, 4), CM.roofTiles);
        roof.rotation.y = Math.PI / 4;
        roof.position.set(b.x, b.floorY + b.wallH + 1.1, b.z);
        roof.geometry.computeVertexNormals();
        roof.castShadow = true;
        roof.receiveShadow = true;
        g.add(roof);
        this.structuresGroup.add(g);
        continue;
      }

      const wallMat = new THREE.MeshStandardMaterial({
        map: CM.plasterTex,
        bumpMap: CM.plasterBump,
        bumpScale: 0.06,
        color: b.wallColor,
        roughness: 0.88,
        metalness: 0.02
      });
      const zocaloMat = new THREE.MeshStandardMaterial({
        map: CM.zocaloTex,
        bumpMap: CM.zocaloBump,
        bumpScale: 0.095,
        color: b.zocaloColor,
        roughness: 0.72,
        metalness: 0.04
      });
      const wt = 0.26;
      const doorW = 1.76;
      const doorH = 2.44;
      const floorH = b.floorH || 3.60;
      const floors = b.floors || 1;

      const buildLevelFacade = (axis, fixedCoord, length, fullWallSpan, yBase, hasDoor, showZocalo) => {
        const zocH = showZocalo ? 0.94 : 0.28;
        const center = axis === 'z' ? b.x : b.z;
        const halfL = length * 0.5;

        const addSeg = (cCenter, segLen, y0, h, mat, extraThick = 0) => {
          if (segLen <= 0.05 || h <= 0.04) return;
          const sx = axis === 'z' ? segLen : wt + extraThick;
          const sz = axis === 'z' ? wt + extraThick : segLen;
          const px = axis === 'z' ? cCenter : fixedCoord;
          const py = y0 + h * 0.5;
          const pz = axis === 'z' ? fixedCoord : cCenter;
          const isZocalo = mat === zocaloMat;
          const isBeam = mat === CM.woodBeam;
          const geo = applyArchitecturalBoxUVs(
            new THREE.BoxGeometry(sx, h, sz),
            px,
            py,
            pz,
            isZocalo ? 1.6 : isBeam ? 1.8 : 2.4,
            isZocalo ? Math.max(0.28, zocH) : isBeam ? 0.9 : 2.4,
            isZocalo ? yBase : null
          );
          const m = new THREE.Mesh(geo, mat);
          m.position.set(px, py, pz);
          m.castShadow = true;
          m.receiveShadow = true;
          g.add(m);
        };

        if (!hasDoor) {
          // Vano alineado al milímetro con buildings.js: winOpenW = min(2.36, fullWallSpan * 0.44), Y = [0.94..2.38]
          const winW = Math.min(2.36, fullWallSpan * 0.44);
          const sideL = halfL - winW * 0.5;
          addSeg(center, length, yBase, zocH, zocaloMat, 0.03);
          if (zocH < 0.94) addSeg(center, length, yBase + zocH, 0.94 - zocH, wallMat, 0.0);
          addSeg(center - winW * 0.5 - sideL * 0.5, sideL, yBase + 0.94, 1.44, wallMat);
          addSeg(center + winW * 0.5 + sideL * 0.5, sideL, yBase + 0.94, 1.44, wallMat);
          addSeg(center, length, yBase + 2.38, floorH - 2.38, wallMat);
          addSeg(center, winW + 0.18, yBase + 2.385, 0.09, CM.woodBeam, 0.05);
        } else {
          const sideLen = halfL - doorW * 0.5;
          const leftC = center - doorW * 0.5 - sideLen * 0.5;
          const rightC = center + doorW * 0.5 + sideLen * 0.5;
          addSeg(leftC, sideLen, yBase, zocH, zocaloMat, 0.03);
          addSeg(rightC, sideLen, yBase, zocH, zocaloMat, 0.03);
          addSeg(leftC, sideLen, yBase + zocH, floorH - zocH, wallMat);
          addSeg(rightC, sideLen, yBase + zocH, floorH - zocH, wallMat);
          addSeg(center, doorW + 0.04, yBase + doorH + 0.02, floorH - doorH - 0.02, wallMat);
          addSeg(center, doorW + 0.28, yBase + doorH + 0.01, 0.12, CM.woodBeam, 0.08);
        }
      };

      const balconyFrontSouth = b.doorSide !== 'north';
      for (let f = 0; f < floors; f++) {
        const yBase = b.floorY + f * floorH;
        const isGround = f === 0;
        const southDoor = isGround ? b.doorSide === 'south' || b.doorSide === 'both' : b.hasBalcony && balconyFrontSouth;
        const northDoor = isGround ? b.doorSide === 'north' || b.doorSide === 'both' : b.hasBalcony && !balconyFrontSouth;
        const westDoor = isGround
          ? Boolean(b.westGroundDoor || (floors === 1 && b.doorSide === 'west'))
          : Boolean(f === 1 && b.westBalcony);
        const eastDoor = isGround && floors === 1 && b.doorSide === 'east';

        buildLevelFacade('z', b.z + b.d * 0.5, b.w, b.w, yBase, southDoor, isGround);
        buildLevelFacade('z', b.z - b.d * 0.5, b.w, b.w, yBase, northDoor, isGround);
        buildLevelFacade('x', b.x - b.w * 0.5, b.d - wt, b.d, yBase, westDoor, isGround);
        buildLevelFacade('x', b.x + b.w * 0.5, b.d - wt, b.d, yBase, eastDoor, isGround);

        // Cornisa colonial de terracota entre niveles (ColonialHouse.tsx)
        if (f > 0) {
          // Marco perimetral (no losa maciza): no tapa el hueco de la escalera ni el interior del piso
          const corniceGeo = applyArchitecturalBoxUVs(buildCorniceRingGeometry(b.w, b.d), b.x, yBase, b.z, 2.0, 1.0);
          const cornice = new THREE.Mesh(corniceGeo, CM.cornice);
          cornice.position.set(b.x, yBase, b.z);
          cornice.castShadow = true;
          cornice.receiveShadow = true;
          g.add(cornice);
        }
      }

      // Acabados arquitectónicos interiores estilo Valle de Cocora / Salento (zócalos pintados, marcos, vigas y barandas)
      buildHouseInteriorArchitecture(b, g, CM, this.sharedMaterials);

      // Escalinatas exteriores de piedra frente a puertas sobre ladera (se fusionan con el bloque estático de la celda)
      for (const ps of b.porchSteps || []) {
        const pw = ps.maxX - ps.minX;
        const ph = ps.maxY - ps.minY;
        const pd = ps.maxZ - ps.minZ;
        if (pw <= 0.05 || ph <= 0.04 || pd <= 0.05) continue;
        const cxP = (ps.minX + ps.maxX) * 0.5;
        const cyP = (ps.minY + ps.maxY) * 0.5;
        const czP = (ps.minZ + ps.maxZ) * 0.5;
        const stepStone = new THREE.Mesh(
          applyArchitecturalBoxUVs(new THREE.BoxGeometry(pw, ph, pd), cxP, cyP, czP, 2.0, 2.0),
          CM.stoneFoundation
        );
        stepStone.position.set(cxP, cyP, czP);
        stepStone.castShadow = false;
        stepStone.receiveShadow = true;
        g.add(stepStone);
      }

      for (let sIdx = 1; sIdx < (b.walkableSlabs?.length || 0); sIdx++) {
        const sl = b.walkableSlabs[sIdx];
        const sw = sl.maxX - sl.minX;
        const sd = sl.maxZ - sl.minZ;
        const cxS = (sl.minX + sl.maxX) * 0.5;
        const czS = (sl.minZ + sl.maxZ) * 0.5;
        const slabMesh = new THREE.Mesh(
          applyArchitecturalBoxUVs(new THREE.BoxGeometry(sw, 0.20, sd), cxS, sl.y - 0.10, czS, 2.0, 2.0),
          CM.woodDeck
        );
        slabMesh.position.set(cxS, sl.y - 0.10, czS);
        slabMesh.castShadow = true;
        slabMesh.receiveShadow = true;
        g.add(slabMesh);
      }

      for (const st of b.stairs || []) {
        const sw = st.maxX - st.minX;
        const cxStair = (st.minX + st.maxX) * 0.5;
        const runZ = st.zEnd - st.zStart;
        const riseY = st.y1 - st.y0;
        const slopeLen = Math.hypot(runZ, riseY);
        const dirSign = runZ >= 0 ? 1 : -1;
        const pitchAng = -dirSign * Math.atan2(riseY, Math.abs(runZ));

        const stringer = new THREE.Mesh(
          applyArchitecturalBoxUVs(new THREE.BoxGeometry(sw - 0.08, 0.18, slopeLen), cxStair, st.y0, st.zStart, 1.8, 1.8),
          CM.woodBeam
        );
        stringer.position.set(cxStair, (st.y0 + st.y1) * 0.5 - 0.10, (st.zStart + st.zEnd) * 0.5);
        stringer.rotation.x = pitchAng;
        stringer.receiveShadow = true;
        g.add(stringer);

        // Tablero lateral de la escalera: es la cara visible del colisionador 'stair_guard' (shared/map/buildings.js),
        // que antes era un muro invisible junto a los peldaños
        const guardX = st.eastSide ? st.minX - 0.08 : st.maxX + 0.08;
        const guardMinZ = Math.min(st.zStart, st.zEnd) + 0.67;
        const guardMaxZ = Math.max(st.zStart, st.zEnd) - 0.67;
        const guardH = st.y1 - (st.y0 + 0.45);
        if (guardMaxZ > guardMinZ && guardH > 0.1) {
          const guardPanel = new THREE.Mesh(new THREE.BoxGeometry(0.10, guardH, guardMaxZ - guardMinZ), CM.woodBeam);
          guardPanel.position.set(guardX, st.y0 + 0.45 + guardH * 0.5, (guardMinZ + guardMaxZ) * 0.5);
          guardPanel.receiveShadow = true;
          g.add(guardPanel);
        }

        const stepCount = 12;
        for (let k = 0; k < stepCount; k++) {
          const t = (k + 0.5) / stepCount;
          const syP = st.y0 + riseY * t - 0.04;
          const szP = st.zStart + runZ * t;
          const stepMesh = new THREE.Mesh(
            applyArchitecturalBoxUVs(new THREE.BoxGeometry(sw - 0.04, 0.08, Math.abs(runZ) / stepCount + 0.06), cxStair, syP, szP, 1.6, 1.6),
            CM.woodDeck
          );
          stepMesh.position.set(cxStair, syP, szP);
          stepMesh.receiveShadow = true;
          g.add(stepMesh);
        }
      }

      // Balcones Coloniales (frontales y esquineros en L) con LOD de detalles florales según calidad gráfica
      const allowSmallDecor = !this.qualityPreset?.lowDetail;
      for (const bal of b.balconies || []) {
        const bw = bal.maxX - bal.minX;
        const bd = bal.maxZ - bal.minZ;
        const cxBal = (bal.minX + bal.maxX) * 0.5;
        const czBal = (bal.minZ + bal.maxZ) * 0.5;

        if (bal.axis === 'x') {
          const outerX = bal.minX + 0.06;
          const longRail = new THREE.Mesh(buildColonialRailingGeo(bd), zocaloMat);
          longRail.position.set(outerX, bal.y, czBal);
          longRail.rotation.y = Math.PI * 0.5;
          longRail.castShadow = true;
          longRail.receiveShadow = true;
          g.add(longRail);

          const endZ = bal.south ? bal.minZ + 0.04 : bal.maxZ - 0.04;
          const capRail = new THREE.Mesh(buildColonialRailingGeo(Math.max(0.6, bw - 0.12)), zocaloMat);
          capRail.position.set(cxBal, bal.y, endZ);
          capRail.castShadow = true;
          capRail.receiveShadow = true;
          g.add(capRail);

          for (const bzOff of [-bd * 0.32, bd * 0.32]) {
            const bracket = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.12), CM.woodBeam);
            bracket.position.set(cxBal, bal.y - 0.46, czBal + bzOff);
            bracket.rotation.z = -0.68;
            bracket.receiveShadow = true;
            g.add(bracket);
          }
          continue;
        }

        const outerZ = bal.south ? bal.maxZ - 0.06 : bal.minZ + 0.06;
        const frontRailMesh = new THREE.Mesh(buildColonialRailingGeo(bw), zocaloMat);
        frontRailMesh.position.set(cxBal, bal.y, outerZ);
        frontRailMesh.castShadow = true;
        frontRailMesh.receiveShadow = true;
        g.add(frontRailMesh);

        const sideRailGeo = buildColonialRailingGeo(Math.max(0.6, bd - 0.12));
        for (const sx of [-1, 1]) {
          if (sx < 0 && bal.openWestEnd) continue;
          const sRail = new THREE.Mesh(sx < 0 ? sideRailGeo : sideRailGeo.clone(), zocaloMat);
          sRail.position.set(cxBal + sx * (bw * 0.5 - 0.04), bal.y, czBal);
          sRail.rotation.y = Math.PI * 0.5;
          sRail.castShadow = true;
          sRail.receiveShadow = true;
          g.add(sRail);
        }

        for (const bxOff of [-bw * 0.36, 0, bw * 0.36]) {
          const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.15), CM.woodBeam);
          bracket.position.set(cxBal + bxOff, bal.y - 0.46, czBal);
          bracket.rotation.x = bal.south ? -0.68 : 0.68;
          bracket.receiveShadow = true;
          g.add(bracket);
        }

        if (allowSmallDecor) {
          for (const pxOff of [-bw * 0.32, 0.05, bw * 0.30]) {
            const potZ = bal.south ? outerZ - 0.18 : outerZ + 0.18;
            const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.075, 0.18, 8), CM.potClay);
            pot.position.set(cxBal + pxOff, bal.y + 0.09, potZ);
            pot.receiveShadow = true;
            const bush = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), CM.potFoliage);
            bush.position.set(cxBal + pxOff, bal.y + 0.25, potZ);
            bush.receiveShadow = true;
            const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6), CM.potFlower);
            bloom.position.set(cxBal + pxOff + 0.05, bal.y + 0.34, potZ + 0.04);
            bloom.receiveShadow = true;
            g.add(pot, bush, bloom);
          }
        }
      }

      // Tipología porche_zocalo_alto: porche frontal cubierto con columnas de cedro, chambrana lateral y tejaroz
      if (b.frontPorch) {
        const fp = b.frontPorch;
        const pw = fp.maxX - fp.minX;
        const pd = fp.maxZ - fp.minZ;
        const pxC = (fp.minX + fp.maxX) * 0.5;
        const pzC = (fp.minZ + fp.maxZ) * 0.5;
        const outerColZ = fp.south ? fp.maxZ - 0.16 : fp.minZ + 0.16;

        const porchBase = new THREE.Mesh(
          applyArchitecturalBoxUVs(new THREE.BoxGeometry(pw, Math.max(0.4, fp.y - b.minGroundY), pd), pxC, (fp.y + b.minGroundY) * 0.5, pzC, 2.2, 2.2),
          CM.stoneFoundation
        );
        porchBase.position.set(pxC, (fp.y + b.minGroundY) * 0.5, pzC);
        porchBase.receiveShadow = true;
        g.add(porchBase);

        for (const cxOff of fp.colOffsets) {
          const pCol = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.82, 8), CM.woodBeam);
          pCol.position.set(b.x + cxOff, fp.y + 1.41, outerColZ);
          pCol.castShadow = true;
          pCol.receiveShadow = true;
          g.add(pCol);
        }

        const headerBeam = new THREE.Mesh(
          applyArchitecturalBoxUVs(new THREE.BoxGeometry(pw + 0.24, 0.16, 0.18), pxC, fp.y + 2.84, outerColZ, 1.8, 0.8),
          CM.woodBeam
        );
        headerBeam.position.set(pxC, fp.y + 2.84, outerColZ);
        headerBeam.receiveShadow = true;
        g.add(headerBeam);

        const awningSlope = new THREE.Mesh(
          applyArchitecturalBoxUVs(new THREE.BoxGeometry(pw + 0.48, 0.11, pd + 0.45), pxC, fp.y + 3.06, pzC, 1.55, 1.55),
          CM.roofTiles
        );
        awningSlope.position.set(pxC, fp.y + 3.06, pzC);
        awningSlope.rotation.x = fp.south ? 0.28 : -0.28;
        awningSlope.castShadow = true;
        awningSlope.receiveShadow = true;
        g.add(awningSlope);
      }

      // Tipología fonda_esquina: cenefa colonial multicolor bajo el alero y canes de madera tallada
      if (b.typology === 'fonda_esquina') {
        const friezeY = b.floorY + b.wallH - 0.22;
        const friezeZ1 = new THREE.Mesh(
          applyArchitecturalBoxUVs(new THREE.BoxGeometry(b.w + 0.08, 0.22, 0.06), b.x, friezeY, b.z, 1.6, 0.22, friezeY - 0.11),
          zocaloMat
        );
        friezeZ1.position.set(b.x, friezeY, b.z + b.d * 0.5 + 0.14);
        const friezeZ2 = new THREE.Mesh(
          applyArchitecturalBoxUVs(new THREE.BoxGeometry(b.w + 0.08, 0.22, 0.06), b.x, friezeY, b.z, 1.6, 0.22, friezeY - 0.11),
          zocaloMat
        );
        friezeZ2.position.set(b.x, friezeY, b.z - b.d * 0.5 - 0.14);
        const friezeX = new THREE.Mesh(
          applyArchitecturalBoxUVs(new THREE.BoxGeometry(0.06, 0.22, b.d + 0.08), b.x, friezeY, b.z, 1.6, 0.22, friezeY - 0.11),
          zocaloMat
        );
        friezeX.position.set(b.x - b.w * 0.5 - 0.14, friezeY, b.z);
        g.add(friezeZ1, friezeZ2, friezeX);
      }

      // Farol colonial exterior en fachada principal
      const lanternZ = b.doorSide === 'north' ? b.z - b.d * 0.5 - 0.16 : b.z + b.d * 0.5 + 0.16;
      const lanternArm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.28), CM.lanternMetal);
      lanternArm.position.set(b.x - 1.35, b.floorY + 2.52, lanternZ);
      lanternArm.receiveShadow = true;
      const lanternGlow = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.20, 0.14), CM.lanternGlow);
      lanternGlow.position.set(b.x - 1.35, b.floorY + 2.38, lanternZ + (b.doorSide === 'north' ? -0.10 : 0.10));
      g.add(lanternArm, lanternGlow);

      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, b.wallH + 0.06, 10), CM.woodBeam);
          col.position.set(b.x + sx * (b.w * 0.5), b.floorY + b.wallH * 0.5, b.z + sz * (b.d * 0.5));
          col.castShadow = true;
          col.receiveShadow = true;
          g.add(col);
        }
      }

      const topWallY = b.floorY + b.wallH;
      if (b.hasAzotea) {
        const pH = 1.02;
        const sideSegW = b.w * 0.5 - 1.1;
        for (const sz of [-1, 1]) {
          for (const sx of [-1, 1]) {
            const pxS = b.x + sx * (1.1 + sideSegW * 0.5);
            const pzS = b.z + sz * (b.d * 0.5 - 0.05);
            const pSeg = new THREE.Mesh(
              applyArchitecturalBoxUVs(new THREE.BoxGeometry(sideSegW, pH, 0.28), pxS, topWallY + pH * 0.5, pzS, 2.2, 2.2),
              CM.stoneFoundation
            );
            pSeg.position.set(pxS, topWallY + pH * 0.5, pzS);
            pSeg.castShadow = true;
            pSeg.receiveShadow = true;
            g.add(pSeg);
          }
        }
        for (const sx of [-1, 1]) {
          const pxS = b.x + sx * (b.w * 0.5 - 0.05);
          const pSide = new THREE.Mesh(
            applyArchitecturalBoxUVs(new THREE.BoxGeometry(0.28, pH, b.d), pxS, topWallY + pH * 0.5, b.z, 2.2, 2.2),
            CM.stoneFoundation
          );
          pSide.position.set(pxS, topWallY + pH * 0.5, b.z);
          pSide.castShadow = true;
          pSide.receiveShadow = true;
          g.add(pSide);
        }
      } else {
        // Techo Colonial Reparado: hastiales de bahareque con UV continua + faldones + tejas 3D con relieve
        const over = 0.65;
        const halfD = b.d * 0.5 + over;
        const rise = 1.78;
        const slopeLen = Math.hypot(halfD, rise);
        const slopeAng = Math.atan2(rise, halfD);
        const roofW = b.w + over * 2;

        const gablesGeo = applyArchitecturalBoxUVs(buildColonialGablesGeo(b.d, rise, b.w), b.x, topWallY, b.z, 2.4, 2.4);
        const gablesMesh = new THREE.Mesh(gablesGeo, wallMat);
        gablesMesh.position.set(b.x, topWallY, b.z);
        gablesMesh.castShadow = true;
        gablesMesh.receiveShadow = true;
        gablesMesh.geometry.computeVertexNormals();
        g.add(gablesMesh);

        for (const sg of [1, -1]) {
          const deckSlope = new THREE.Mesh(
            applyArchitecturalBoxUVs(new THREE.BoxGeometry(roofW, 0.12, slopeLen), b.x, topWallY, b.z, 1.55, 1.55),
            CM.roofUnderlay
          );
          deckSlope.position.set(b.x, topWallY + rise * 0.5 + 0.02, b.z + sg * halfD * 0.5);
          deckSlope.rotation.x = sg * slopeAng;
          deckSlope.geometry.computeVertexNormals();
          deckSlope.castShadow = true;
          deckSlope.receiveShadow = true;
          g.add(deckSlope);

          const eaveBeam = new THREE.Mesh(
            applyArchitecturalBoxUVs(new THREE.BoxGeometry(roofW, 0.12, 0.14), b.x, topWallY, b.z, 1.8, 0.8),
            CM.woodBeam
          );
          eaveBeam.position.set(b.x, topWallY - 0.02, b.z + sg * (halfD - 0.07));
          eaveBeam.receiveShadow = true;
          g.add(eaveBeam);
        }

        const tilesGeo = buildColonialRoofTilesGeo(roofW, slopeLen, slopeAng, topWallY, halfD, rise);
        const tilesMesh = new THREE.Mesh(tilesGeo, CM.roofTiles);
        tilesMesh.position.set(b.x, 0, b.z);
        tilesMesh.castShadow = true;
        tilesMesh.receiveShadow = true;
        g.add(tilesMesh);

        // Tipología altillo_dos_aguas: buhardilla tradicional cafetera de madera y teja en el faldón principal
        if (b.typology === 'altillo_dos_aguas') {
          const dSign = b.doorSide === 'north' ? -1 : 1;
          const dormZ = b.z + dSign * (b.d * 0.22);
          const dormY = topWallY + rise * 0.62;
          const dormBody = new THREE.Mesh(
            applyArchitecturalBoxUVs(new THREE.BoxGeometry(2.35, 1.25, 1.75), b.x, dormY, dormZ, 2.4, 2.4),
            wallMat
          );
          dormBody.position.set(b.x, dormY, dormZ);
          dormBody.castShadow = true;
          dormBody.receiveShadow = true;
          const dormShutter = new THREE.Mesh(
            applyArchitecturalBoxUVs(new THREE.BoxGeometry(1.15, 0.78, 0.12), b.x, dormY + 0.04, dormZ, 1.2, 0.78, dormY - 0.35),
            zocaloMat
          );
          dormShutter.position.set(b.x, dormY + 0.04, dormZ + dSign * 0.88);
          dormShutter.receiveShadow = true;
          const dormRoofL = new THREE.Mesh(
            applyArchitecturalBoxUVs(new THREE.BoxGeometry(1.42, 0.1, 2.05), b.x, dormY + 0.78, dormZ, 1.5, 1.5),
            CM.roofTiles
          );
          dormRoofL.position.set(b.x - 0.62, dormY + 0.78, dormZ);
          dormRoofL.rotation.z = 0.42;
          dormRoofL.castShadow = true;
          const dormRoofR = new THREE.Mesh(
            applyArchitecturalBoxUVs(new THREE.BoxGeometry(1.42, 0.1, 2.05), b.x, dormY + 0.78, dormZ, 1.5, 1.5),
            CM.roofTiles
          );
          dormRoofR.position.set(b.x + 0.62, dormY + 0.78, dormZ);
          dormRoofR.rotation.z = -0.42;
          dormRoofR.castShadow = true;
          g.add(dormBody, dormShutter, dormRoofL, dormRoofR);
        }
      }

      if (b.hasTower) {
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.65, 4.2, 8), zocaloMat);
        tower.position.set(b.x - b.w * 0.24, topWallY + 2.4, b.z);
        tower.castShadow = true;
        tower.receiveShadow = true;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(2.1, 2.2, 8), CM.roofTiles);
        spire.geometry.computeVertexNormals();
        spire.position.set(b.x - b.w * 0.24, topWallY + 5.6, b.z);
        spire.castShadow = true;
        spire.receiveShadow = true;
        const cross = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), goldMat);
        cross.position.set(b.x - b.w * 0.24, topWallY + 6.9, b.z);
        g.add(tower, spire, cross);
      }

      // Iluminación interior cálida en las casas principales del pueblo
      if (warmHouseLights < 6) {
        warmHouseLights++;
        this.addLightAnchor(g, '#ffcf75', 1.15, 13.5, 1.7, b.x, b.floorY + 2.75, b.z);
      }

      this.structuresGroup.add(g);
    }

    // Construir Puertas Interactivas/Destructibles (E para abrir/cerrar, destructibles a disparos)
    // Agrupadas en InstancedMesh por variante GLB (pivote exacto en bisagra) o respaldo de 3 mallas instanciadas
    this.doorBatcher = new DoorBatcher(
      this.structuresGroup,
      { leaf: doorWoodMat, inset: zocaloOrBeamMat(beamMat), handle: goldMat },
      getLoadedDoorPrototypes(this.sharedMaterials, this.sharedGeometries)
    );
    yield;
    for (const d of map.doors || []) {
      const pivot = new THREE.Group();
      // La bisagra va en el borde menor de la hoja (o en el mayor si hingeMax: la hoja derecha de una contraventana)
      const halfW = d.width * 0.5 * (d.hingeMax ? -1 : 1);
      if (d.axis === 'z') {
        pivot.position.set(d.x - halfW, d.y, d.z);
      } else {
        pivot.position.set(d.x, d.y, d.z - halfW);
      }
      const batchIndex = this.doorBatcher.add(d, pivot);

      this.doorVisuals.set(d.id, {
        data: d,
        pivot,
        batchIndex,
        curAngle: 0,
        targetAngle: 0
      });
    }
    this.doorBatcher.build();

    // Construir Ventanas Coloniales Transparentes y Rompibles (transparent: true, opacity: 0.35, depthWrite: false)
    // Agrupadas por zona y material (windowBatch.js): romper una ventana colapsa solo sus vértices
    const shutterPalette = ['#2b6cb0', '#2f7a4f', '#c8652f', '#0284c7'];
    let winIdx = 0;
    this.windowBatcher = new WindowBatcher(this.structuresGroup);
    for (const w of map.windows || []) {
      if (w.style === HOUSE_GLASS_STYLE) continue; // vidrios de las casas: destructibleHouses.js
      const frameHex = shutterPalette[winIdx % shutterPalette.length];
      winIdx++;
      const { group: wg } = buildFittedWindowGroup(w, frameHex, this.sharedMaterials);
      this.windowBatcher.add(w.id, wg);
      this.windowVisuals.set(w.id, { data: w });
    }
    this.windowBatcher.build();
    for (const w of map.windows || []) {
      if (w.broken && w.style !== HOUSE_GLASS_STYLE) this.windowBatcher.setVisible(w.id, false);
    }

    yield;
    this.mergeStaticStructures();
    yield;
    this.addEraStructures(map);
    yield;
    this.buildDestructibleHouses(map);
  },

  // Edificaciones de época (GLB del repo CocoraStrike) colocadas por shared/map/eraStructures.js. Se añaden
  // DESPUÉS de fusionar los estáticos: sus geometrías son compartidas entre copias y no deben bakearse.
  addEraStructures(map) {
    this.eraModels = [];
    const castEraShadows = !this.qualityPreset?.lowDetail;
    for (const e of map.eraStructures || []) {
      // El árbol de Navidad y los puentes de madera salen fundidos por material (eventModels.js)
      const model = createEraModel(e.key);
      if (!model) continue;
      model.position.set(e.x, e.y, e.z);
      model.rotation.y = e.rotY;
      model.matrixAutoUpdate = false;
      model.updateMatrix();
      model.traverse((o) => {
        o.matrixAutoUpdate = false;
        o.updateMatrix();
        if (o.isMesh) {
          o.castShadow = castEraShadows;
          o.receiveShadow = true;
        }
      });
      model.updateMatrixWorld(true);
      this.structuresGroup.add(model);
      this.eraModels.push(model);
      if (e.key === 'arbol_navidad') this.setupChristmasTree(model, map.christmasTree);
      // Puentes destructibles: el modelo se parte en sus tramos (client/js/world/bridges.js)
      if (e.bridge !== undefined) this.setupBridgeSections(model, e.bridge);
    }
  },

  // Fusiona las piezas estáticas de las estructuras (muros, techos, escalones, barandas, cimientos,
  // monumento, restos del helicóptero...) que comparten material y banderas de sombra, agrupadas por
  // zonas de 64 m. Los triángulos, materiales y sombras son exactamente los mismos; solo cambia que
  // se envían en muchas menos llamadas de dibujo. Puertas, ventanas, piezas transparentes, ocultas
  // o con lógica propia quedan intactas. Los materiales que solo difieren en color, rugosidad o metalicidad
  // se agrupan en uno (materialConsolidation.js) y esos valores viajan como atributos de vértice.
  mergeStaticStructures() {
    const consolidatedMats = (this._consolidatedMats ??= new Map());
    const root = this.structuresGroup;
    const keepRoots = new Set();
    for (const entry of this.doorVisuals.values()) keepRoots.add(entry.pivot);
    for (const anchor of this.lightAnchors) keepRoots.add(anchor);
    // El rotor gira: sus ~20 piezas se funden por material dentro de su propio grupo (sigue girando entero).
    // El cañón no se mueve: entra en la fusión estática normal.
    if (this.heliAnimState?.rotorHead) {
      mergeSubtreeByMaterial(this.heliAnimState.rotorHead);
      keepRoots.add(this.heliAnimState.rotorHead);
    }
    if (this.heliAnimState?.chinGun) {
      this.heliAnimState.chinGun.traverse((o) => {
        delete o.userData.keepSeparate;
      });
    }
    if (this.heliAnimState?.fireMeshes) {
      for (const f of this.heliAnimState.fireMeshes) keepRoots.add(f.mesh);
    }

    root.updateMatrixWorld(true);
    const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const defaultOnBeforeRender = THREE.Object3D.prototype.onBeforeRender;
    // 128 m: con la consolidación de materiales, menos llamadas sin dibujar más triángulos fuera de vista
    const CELL = 128;

    const buckets = new Map();
    const visit = (obj, chainVisible) => {
      if (keepRoots.has(obj)) return;
      const visible = chainVisible && obj.visible;
      for (let i = 0; i < obj.children.length; i++) visit(obj.children[i], visible);
      if (!obj.isMesh || obj.isInstancedMesh || obj.isSkinnedMesh || !visible) return;
      const mat = obj.material;
      const geo = obj.geometry;
      if (!mat || Array.isArray(mat) || mat.transparent) return;
      if (obj.onBeforeRender !== defaultOnBeforeRender || obj.userData.keepSeparate) return;
      // (los grupos de la geometría solo importan con materiales en arreglo, ya excluidos arriba)
      if (!geo.attributes.position || geo.morphAttributes.position) return;
      const names = Object.keys(geo.attributes).sort();
      for (const n of names) if (geo.attributes[n].isInterleavedBufferAttribute) return;
      const matKey = consolidationKey(mat);
      // En un grupo consolidado, `color` (y la rugosidad/metalicidad) salen del material de cada pieza
      const extra = matKey ? consolidatedAttributeNames(mat) : [];
      const partNames = matKey ? [...names.filter((n) => !extra.includes(n)), ...extra].sort() : names;
      const signature = partNames.map((n) => n + (extra.includes(n) ? '' : geo.attributes[n].itemSize)).join(',');
      const e = obj.matrixWorld.elements;
      const cell = Math.floor(e[12] / CELL) + ':' + Math.floor(e[14] / CELL);
      const key = [cell, matKey ?? mat.uuid, obj.castShadow, obj.receiveShadow, obj.renderOrder, obj.frustumCulled, signature].join('|');
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          material: matKey ? getConsolidatedMaterial(mat, matKey, consolidatedMats) : mat,
          consolidated: Boolean(matKey),
          names: partNames,
          meshes: [],
          castShadow: obj.castShadow,
          receiveShadow: obj.receiveShadow,
          renderOrder: obj.renderOrder,
          frustumCulled: obj.frustumCulled
        };
        buckets.set(key, bucket);
      }
      bucket.meshes.push(obj);
    };
    visit(root, true);

    const toMatrix = new THREE.Matrix4();
    for (const bucket of buckets.values()) {
      if (bucket.meshes.length < 2) continue;

      // Pasar cada pieza a triángulos sueltos en coordenadas del grupo raíz
      const parts = [];
      let vertexCount = 0;
      for (const mesh of bucket.meshes) {
        const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        toMatrix.multiplyMatrices(rootInverse, mesh.matrixWorld);
        g.applyMatrix4(toMatrix);
        if (bucket.consolidated) bakeMaterialAttributes(g, mesh.material);
        // Una escala en espejo invierte el sentido de los triángulos: restaurarlo
        if (toMatrix.determinant() < 0) {
          for (const n of bucket.names) {
            const attr = g.attributes[n];
            const size = attr.itemSize;
            const arr = attr.array;
            for (let v = 0; v < attr.count; v += 3) {
              for (let c = 0; c < size; c++) {
                const a = (v + 1) * size + c;
                const b = (v + 2) * size + c;
                const tmp = arr[a];
                arr[a] = arr[b];
                arr[b] = tmp;
              }
            }
          }
        }
        parts.push(g);
        vertexCount += g.attributes.position.count;
      }

      const merged = new THREE.BufferGeometry();
      for (const n of bucket.names) {
        const first = parts[0].attributes[n];
        const out = new first.array.constructor(vertexCount * first.itemSize);
        let offset = 0;
        for (const g of parts) {
          out.set(g.attributes[n].array, offset);
          offset += g.attributes[n].array.length;
        }
        merged.setAttribute(n, new THREE.BufferAttribute(out, first.itemSize, first.normalized));
      }
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      for (const g of parts) g.dispose();

      const mergedMesh = new THREE.Mesh(merged, bucket.material);
      mergedMesh.castShadow = bucket.castShadow;
      mergedMesh.receiveShadow = bucket.receiveShadow;
      mergedMesh.renderOrder = bucket.renderOrder;
      mergedMesh.frustumCulled = bucket.frustumCulled;
      mergedMesh.matrixAutoUpdate = false;
      mergedMesh.updateMatrix();

      for (const mesh of bucket.meshes) {
        mesh.removeFromParent();
        if (
          !this.sharedGeometries.has(mesh.geometry) &&
          !isSharedArmasV1Geometry(mesh.geometry) &&
          !isSharedAircraftGeometry(mesh.geometry)
        ) {
          mesh.geometry.dispose();
        }
      }
      root.add(mergedMesh);
    }

    // Quitar los grupos que quedaron vacíos (menos objetos que recorrer cada fotograma)
    const prune = (obj) => {
      for (let i = obj.children.length - 1; i >= 0; i--) {
        const child = obj.children[i];
        prune(child);
        if (child.children.length === 0 && !child.isMesh && !child.isLight && !keepRoots.has(child) &&
          child.type === 'Group') {
          child.removeFromParent();
        }
      }
    };
    prune(root);

    // Las piezas estáticas restantes no necesitan recalcular su matriz cada fotograma
    const freeze = (obj) => {
      if (keepRoots.has(obj)) return;
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
      for (let i = 0; i < obj.children.length; i++) freeze(obj.children[i]);
    };
    for (let i = 0; i < root.children.length; i++) freeze(root.children[i]);
    root.updateMatrixWorld(true);
  },

  syncDoors(doorsList = []) {
    for (const s of doorsList) {
      this.applyDoorState({
        doorId: s.id,
        isOpen: s.isOpen,
        hp: s.hp,
        destroyed: s.destroyed
      }, false);
    }
  },

  applyDoorState(payload, spawnDebris = true) {
    if (!payload) return;
    const entry = this.doorVisuals.get(payload.doorId);
    if (!entry) return;
    const d = entry.data;
    d.isOpen = Boolean(payload.isOpen);
    d.hp = payload.hp ?? d.hp;
    const justDestroyed = Boolean(payload.destroyed) && !d.destroyed;
    d.destroyed = Boolean(payload.destroyed);
    if (d.collider) d.collider.enabled = !d.isOpen && !d.destroyed;

    if (d.destroyed) {
      this.doorBatcher?.setVisible(entry.batchIndex, false);
      if (justDestroyed && spawnDebris) {
        this.spawnDoorBreakFX(d.x, d.y + 1.1, d.z);
      }
    } else {
      this.doorBatcher?.setVisible(entry.batchIndex, true);
      entry.targetAngle = d.isOpen ? d.swingSign * 1.48 : 0;
    }
  },

  syncBrokenWindows(brokenIds = []) {
    const set = new Set(brokenIds);
    for (const [id, entry] of this.windowVisuals.entries()) {
      const isBrk = set.has(id);
      entry.data.broken = isBrk;
      if (entry.data.collider) entry.data.collider.enabled = !isBrk;
      if (entry.glassMesh) entry.glassMesh.visible = !isBrk;
      else this.windowBatcher?.setVisible(id, !isBrk);
    }
  },

  applyWindowBroken(payload, spawnFX = true) {
    if (!payload) return;
    const entry = this.windowVisuals.get(payload.windowId);
    if (!entry) return;
    entry.data.broken = true;
    if (entry.data.collider) entry.data.collider.enabled = false;
    if (entry.glassMesh) entry.glassMesh.visible = false;
    else this.windowBatcher?.setVisible(payload.windowId, false);
    if (spawnFX) {
      this.spawnWindowShatterFX(
        payload.x ?? entry.data.x,
        payload.y ?? (entry.data.y + entry.data.height * 0.5),
        payload.z ?? entry.data.z
      );
    }
  }
};
