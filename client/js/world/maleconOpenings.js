// client/js/world/maleconOpenings.js
// Dibujo de las entradas del pabellón de cristal y de la cancha de fútbol del Malecón: el GLB trae el vidrio y la reja
// enteros, así que se recorta el hueco (medidas en shared/map/maleconOpenings.js) y a la puerta se le pone su marco.
// Los choques salen de shared/: si cambia el hueco, cambian los dos.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAVILION_DOOR, SOCCER_GATE } from '../../../shared/map/maleconOpenings.js';

/** Marco de la puerta: grueso de cada pieza y fondo (cz), que tapa el canto del vidrio, inclinado hacia adentro. */
const DOOR_FRAME = Object.freeze({ thick: 0.1, cz0: -22.36, cz1: -21.58, bottom: 0.25 });
/** Marco del sector → corredor: x = cx, z = cz. */
const TO_CORRIDOR = new THREE.Matrix4().makeRotationY(Math.PI / 4);

/** Vértice a `t` entre dos: cada uno es [cx, y, cz, ...atributos]. */
const mixVertex = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Parte un polígono convexo por el plano `axis = at`: [lo que queda por debajo, lo que queda por encima]. */
function splitPolygon(poly, axis, at) {
  const below = [];
  const above = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (a[axis] <= at) below.push(a);
    if (a[axis] >= at) above.push(a);
    if ((a[axis] < at && b[axis] > at) || (a[axis] > at && b[axis] < at)) {
      const m = mixVertex(a, b, (at - a[axis]) / (b[axis] - a[axis]));
      below.push(m);
      above.push(m);
    }
  }
  return [below, above];
}

/**
 * Copia de `mesh` sin lo que cae dentro del hueco, con la geometría en el marco local de la malla. Una InstancedMesh queda
 * en una sola malla (son unas pocas barras).
 * @param {THREE.Mesh} mesh su mundo es el marco del sector: el modelo aún no cuelga del mapa
 * @param {import('../../../shared/map/maleconOpenings.js').Opening} o
 * @returns {THREE.Mesh}
 */
export function cutOpening(mesh, o) {
  mesh.updateWorldMatrix(true, false);
  const src = mesh.geometry;
  const { position, normal, uv } = src.attributes;
  const count = src.index ? src.index.count : position.count;
  const planes = [[0, o.cx0, o.cx1], [1, o.y0, o.y1], [2, o.cz0, o.cz1]];
  const out = { position: [], normal: [], uv: [] };
  const emit = (poly) => {
    for (let i = 1; i + 1 < poly.length; i++) {
      for (const v of [poly[0], poly[i], poly[i + 1]]) {
        out.position.push(v[3], v[4], v[5]);
        out.normal.push(v[6], v[7], v[8]);
        out.uv.push(v[9], v[10]);
      }
    }
  };
  const instance = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const toCorridor = new THREE.Matrix4().multiplyMatrices(TO_CORRIDOR, mesh.matrixWorld);
  for (let k = 0; k < (mesh.isInstancedMesh ? mesh.count : 1); k++) {
    if (mesh.isInstancedMesh) mesh.getMatrixAt(k, instance);
    normalMatrix.getNormalMatrix(instance);
    for (let t = 0; t + 2 < count; t += 3) {
      let poly = [];
      for (let j = t; j < t + 3; j++) {
        const i = src.index ? src.index.getX(j) : j;
        p.fromBufferAttribute(position, i).applyMatrix4(instance);
        n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
        const local = [p.x, p.y, p.z, n.x, n.y, n.z, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0];
        p.applyMatrix4(toCorridor);
        poly.push([p.x, p.y, p.z, ...local]);
      }
      // Lo de afuera de cada par de planos se queda; lo que sobra al final está dentro del hueco
      for (const [axis, lo, hi] of planes) {
        const [before, rest] = splitPolygon(poly, axis, lo);
        emit(before);
        const [within, after] = splitPolygon(rest, axis, hi);
        emit(after);
        poly = within;
        if (poly.length < 3) break;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(out.normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  const cut = new THREE.Mesh(geometry, mesh.material);
  cut.name = mesh.name;
  cut.userData = mesh.userData;
  cut.position.copy(mesh.position);
  cut.quaternion.copy(mesh.quaternion);
  cut.scale.copy(mesh.scale);
  return cut;
}

/** Marco de la puerta del pabellón (dos jambas y el dintel), en el marco del sector. */
function doorFrameGeometry() {
  const o = PAVILION_DOOR;
  const { thick, cz0, cz1, bottom } = DOOR_FRAME;
  const box = (cx0, cx1, y0, y1) => {
    const g = new THREE.BoxGeometry(cx1 - cx0, y1 - y0, cz1 - cz0);
    return g.translate((cx0 + cx1) / 2, (y0 + y1) / 2, (cz0 + cz1) / 2);
  };
  const parts = [
    box(o.cx0 - thick, o.cx0, bottom, o.y1),
    box(o.cx1, o.cx1 + thick, bottom, o.y1),
    box(o.cx0 - thick, o.cx1 + thick, o.y1, o.y1 + thick)
  ];
  return mergeGeometries(parts).applyMatrix4(TO_CORRIDOR.clone().invert());
}

/** Qué mallas del GLB se recortan en cada sector. GLTFLoader cambia los espacios de los nombres por «_». */
const CUTS = Object.freeze({
  north: { opening: PAVILION_DOOR, meshes: /^Faceted[ _]glass[ _]curtain[ _]walls$/ },
  central: { opening: SOCCER_GATE, meshes: /^(Chain-link[ _]soccer[ _]fencing|Dark[ _]perimeter[ _]fence[ _]posts[ _]and[ _]rails)$/ }
});

/**
 * Abre las entradas en el modelo de un sector recién cargado: antes de colgarlo del mapa (su mundo aún es el marco del
 * sector), de registrar sus mallas (sombras, instancias) y de mudar las piezas del Central a la plaza del Sur.
 * @param {THREE.Object3D} sectorRoot
 * @param {string} sectorKey
 */
export function openMaleconEntrances(sectorRoot, sectorKey) {
  const cut = CUTS[sectorKey];
  if (!cut) return;
  sectorRoot.updateMatrixWorld(true);
  const targets = [];
  sectorRoot.traverse((o) => {
    if (o.isMesh && cut.meshes.test(o.name)) targets.push(o);
  });
  for (const mesh of targets) {
    const parent = mesh.parent;
    parent.add(cutOpening(mesh, cut.opening));
    parent.remove(mesh);
  }
  // El marco va dentro del pabellón: se oculta con él si lo derriban
  const pavilion = sectorKey === 'north' && sectorRoot.getObjectByName('destructible_pabellon_cristal');
  if (!pavilion) return;
  const steel = pavilion.children.find((o) => /mullions/.test(o.name));
  const toPavilion = pavilion.matrixWorld.clone().invert();
  const frame = new THREE.Mesh(doorFrameGeometry().applyMatrix4(toPavilion), steel?.material ?? new THREE.MeshStandardMaterial({ color: 0xf2f2ee }));
  frame.name = 'Marco_puerta_pabellon';
  pavilion.add(frame);
}
