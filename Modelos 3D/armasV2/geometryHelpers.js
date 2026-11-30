// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.
import * as THREE from 'three';
/**
 * Creates a beveled ExtrudeGeometry from a 2D [x, y] profile, centered on Z = 0,
 * with normalized UVs so procedural wood/knurling textures map cleanly.
 */
export function createExtrudedProfile(points, depth, bevel = {}) {
    const shape = new THREE.Shape();
    points.forEach(([x, y], index) => {
        if (index === 0)
            shape.moveTo(x, y);
        else
            shape.lineTo(x, y);
    });
    shape.closePath();
    const bevelThickness = bevel.bevelThickness ?? Math.min(depth * 0.12, 0.02);
    const bevelSize = bevel.bevelSize ?? Math.min(depth * 0.12, 0.02);
    const bevelSegments = bevel.bevelSegments ?? 2;
    const geom = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: bevelThickness > 0 && bevelSize > 0,
        bevelThickness,
        bevelSize,
        bevelSegments,
        curveSegments: 10,
    });
    // Center extrusion around Z = 0
    geom.translate(0, 0, -depth * 0.5);
    geom.computeVertexNormals();
    return geom;
}
/**
 * Creates a rounded rectangle beveled extrusion centered at (0, 0, 0).
 */
export function createRoundedBox(width, height, depth, radius = 0.02, bevel = 0.012) {
    const r = Math.min(radius, width * 0.45, height * 0.45);
    const hw = width * 0.5;
    const hh = height * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    const innerDepth = Math.max(0.004, depth - bevel * 2);
    const geom = new THREE.ExtrudeGeometry(shape, {
        depth: innerDepth,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
        curveSegments: 6,
    });
    geom.translate(0, 0, -innerDepth * 0.5);
    geom.computeVertexNormals();
    return geom;
}
/**
 * Creates a LatheGeometry whose rotational axis runs along +X.
 * Each point is [xPosition, radius].
 */
export function createLatheAlongX(profile, radialSegments = 24) {
    const lathePoints = profile.map(([x, r]) => new THREE.Vector2(Math.max(0.0001, r), x));
    const geom = new THREE.LatheGeometry(lathePoints, radialSegments);
    // Rotate -90 deg around Z so +Y maps to +X
    geom.rotateZ(-Math.PI / 2);
    geom.computeVertexNormals();
    return geom;
}
/**
 * Creates a CylinderGeometry aligned along the +X axis.
 */
export function createCylinderX(radiusTop, radiusBottom, length, radialSegments = 20, openEnded = false) {
    const geom = new THREE.CylinderGeometry(radiusTop, radiusBottom, length, radialSegments, 1, openEnded);
    geom.rotateZ(-Math.PI / 2);
    return geom;
}
/**
 * Creates a CylinderGeometry aligned along the Z axis (for transverse pins, axles, sights).
 */
export function createCylinderZ(radius, length, radialSegments = 16) {
    const geom = new THREE.CylinderGeometry(radius, radius, length, radialSegments);
    geom.rotateX(Math.PI / 2);
    return geom;
}
/**
 * Creates a smooth curved TubeGeometry from 3D control points.
 */
export function createCurvedTube(points, radius, tubularSegments = 20, radialSegments = 8) {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
}
/**
 * Adds a realistic hollow-crowned barrel group along +X starting at xStart.
 */
export function buildHollowBarrel(options) {
    const { xStart, yCenter, length, outerRadiusStart, outerRadiusEnd = outerRadiusStart, innerRadius, steelMaterial, boreMaterial, radialSegments = 24, crownChamfer = 0.015, } = options;
    const group = new THREE.Group();
    const xEnd = xStart + length;
    const boreDepth = Math.min(length * 0.45, 0.45);
    const profile = [
        [xStart, 0.001],
        [xStart, outerRadiusStart],
        [xEnd - crownChamfer, outerRadiusEnd],
        [xEnd, Math.max(innerRadius + 0.006, outerRadiusEnd - crownChamfer * 0.6)],
        [xEnd, innerRadius],
        [xEnd - boreDepth, innerRadius],
    ];
    const outerGeom = createLatheAlongX(profile, radialSegments);
    const outerMesh = new THREE.Mesh(outerGeom, steelMaterial);
    outerMesh.position.y = yCenter;
    group.add(outerMesh);
    // Dark inner bore cap slightly recessed inside muzzle
    const boreCapGeom = createCylinderX(innerRadius * 0.99, innerRadius * 0.99, boreDepth, 16);
    const boreCap = new THREE.Mesh(boreCapGeom, boreMaterial);
    boreCap.position.set(xEnd - boreDepth * 0.55, yCenter, 0);
    group.add(boreCap);
    return group;
}
/**
 * Builds a MIL-STD-1913 Picatinny rail along the X axis with slotted recoil teeth.
 */
export function buildPicatinnyRail(options) {
    const { length, width = 0.21, height = 0.085, pitch = 0.1, material, } = options;
    const group = new THREE.Group();
    // Lower stem running continuous along length
    const stemGeom = new THREE.BoxGeometry(length, height * 0.48, width * 0.68);
    const stem = new THREE.Mesh(stemGeom, material);
    stem.position.y = height * 0.24;
    group.add(stem);
    // Slotted transverse rail lugs using InstancedMesh for optimal performance
    const toothLength = pitch * 0.54;
    const count = Math.max(2, Math.floor(length / pitch));
    const startX = -((count - 1) * pitch) * 0.5;
    const toothGeom = new THREE.BoxGeometry(toothLength, height * 0.56, width);
    const instancedTeeth = new THREE.InstancedMesh(toothGeom, material, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
        dummy.position.set(startX + i * pitch, height * 0.72, 0);
        dummy.updateMatrix();
        instancedTeeth.setMatrixAt(i, dummy.matrix);
    }
    instancedTeeth.instanceMatrix.needsUpdate = true;
    group.add(instancedTeeth);
    return group;
}
/**
 * Adds a mesh to a parent group with position/rotation convenience.
 */
export function placeMesh(parent, geometry, material, position, rotation) {
    const mesh = new THREE.Mesh(geometry, material);
    if (position)
        mesh.position.set(position[0], position[1], position[2]);
    if (rotation)
        mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    parent.add(mesh);
    return mesh;
}
/**
 * Helper to create a labeled weapon anatomical sub-group.
 */
export function createPartGroup(id, label, explodeOffset) {
    const group = new THREE.Group();
    group.name = id;
    return {
        id,
        label,
        group,
        explodeOffset: new THREE.Vector3(...explodeOffset),
        basePosition: new THREE.Vector3(0, 0, 0),
    };
}
/**
 * Finalizes a weapon model: mounts all parts into a centered root group, enables shadows,
 * counts total triangles & meshes, and wires clean geometry disposal.
 */
export function finalizeWeaponModel(parts, defaultCameraDistance, muzzle = [0, 0, 0]) {
    const root = new THREE.Group();
    const assembly = new THREE.Group();
    assembly.name = 'weapon-assembly';
    root.add(assembly);
    for (const part of parts) {
        part.basePosition.copy(part.group.position);
        assembly.add(part.group);
    }
    // Update matrices and center the whole assembly around (0, 0, 0)
    root.updateMatrixWorld(true);
    const bbox = new THREE.Box3().setFromObject(assembly);
    const center = new THREE.Vector3();
    const dimensions = new THREE.Vector3();
    bbox.getCenter(center);
    bbox.getSize(dimensions);
    assembly.position.set(-center.x, -center.y, -center.z);
    let triangleCount = 0;
    let meshCount = 0;
    const geometries = new Set();
    root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            meshCount += 1;
            const geom = obj.geometry;
            geometries.add(geom);
            const instances = obj instanceof THREE.InstancedMesh ? obj.count : 1;
            if (geom.index) {
                triangleCount += (geom.index.count / 3) * instances;
            }
            else if (geom.attributes.position) {
                triangleCount += (geom.attributes.position.count / 3) * instances;
            }
        }
    });
    return {
        root,
        parts,
        defaultCameraDistance,
        triangleCount: Math.round(triangleCount),
        meshCount,
        dimensions,
        muzzle: new THREE.Vector3(muzzle[0], muzzle[1], muzzle[2]).sub(center),
        dispose: () => {
            geometries.forEach((g) => g.dispose());
            geometries.clear();
        },
    };
}
// ---------------------------------------------------------------------------------
// Ayudantes añadidos para el arsenal explosivo (granadas, bombas, cohetes, caseras)
// ---------------------------------------------------------------------------------
/**
 * Torneado vertical (eje +Y). Es el perfil natural de botellas, granadas y
 * cabezas de combate: se describe el contorno como [altura, radio].
 */
export function createLatheAlongY(profile, radialSegments = 28) {
    const points = profile.map(([y, r]) => new THREE.Vector2(Math.max(0.0001, r), y));
    const geom = new THREE.LatheGeometry(points, radialSegments);
    geom.computeVertexNormals();
    return geom;
}
/**
 * Hélice tubular: sirve para muelles, cables enrollados y mechas retorcidas.
 * `turns` controla las vueltas y `taper` reduce el radio del hilo hacia el final.
 */
export function createHelixTube(options) {
    const { turns, height, coilRadius, wireRadius, taper = 1, segmentsPerTurn = 14, radialSegments = 6, } = options;
    const total = Math.max(8, Math.round(turns * segmentsPerTurn));
    const pts = [];
    for (let i = 0; i <= total; i++) {
        const t = i / total;
        const a = t * turns * Math.PI * 2;
        const r = coilRadius * (1 + (taper - 1) * t);
        pts.push(new THREE.Vector3(Math.cos(a) * r, t * height, Math.sin(a) * r));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), total, wireRadius, radialSegments, false);
}
/**
 * Calcomanía plana orientada hacia +Z, pensada para pegarse sobre un cuerpo
 * cilíndrico o esférico sin pelearse con el z-fighting (el material lleva polygonOffset).
 */
export function createDecalPlane(width, height) {
    return new THREE.PlaneGeometry(width, height, 1, 1);
}
/**
 * Calcomanía cilíndrica: envuelve un sector de cilindro, ideal para etiquetas
 * alrededor de botes de humo, tubos y botellas.
 */
export function createCurvedDecal(radius, height, thetaLength = Math.PI * 0.9, segments = 24) {
    return new THREE.CylinderGeometry(radius, radius, height, segments, 1, true, -thetaLength * 0.5, thetaLength);
}
/**
 * Reescala un conjunto de piezas ya construidas para ajustar el modelo a su tamaño
 * físico real (1 unidad de escena = 10 cm). Se escala también el vector de despiece
 * para que la separación entre piezas guarde la misma proporción visual.
 */
export function scaleWeaponParts(parts, factor) {
    for (const part of parts) {
        part.group.scale.setScalar(factor);
        part.explodeOffset.multiplyScalar(factor);
    }
}
/** Banda/anillo orientado en el plano XZ (perpendicular al eje Y). */
export function createBandRing(radius, tube, radialSegments = 10, tubularSegments = 30) {
    const geom = new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments);
    geom.rotateX(Math.PI / 2);
    return geom;
}
/**
 * Distribuye instancias sobre la superficie de una esfera. Se usa para la
 * malla de fragmentación de las granadas y para los clavos de las cargas caseras.
 */
export function buildSphereScatter(options) {
    const { geometry, material, radius, rings, perRing, yScale = 1 } = options;
    const total = rings * perRing;
    const mesh = new THREE.InstancedMesh(geometry, material, total);
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    let i = 0;
    for (let r = 0; r < rings; r++) {
        const phi = ((r + 0.5) / rings) * Math.PI;
        for (let p = 0; p < perRing; p++) {
            const theta = ((p + (r % 2) * 0.5) / perRing) * Math.PI * 2;
            const dir = new THREE.Vector3(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta));
            dummy.position.set(dir.x * radius, dir.y * radius * yScale, dir.z * radius);
            dummy.quaternion.setFromUnitVectors(up, dir.clone().normalize());
            dummy.updateMatrix();
            mesh.setMatrixAt(i++, dummy.matrix);
        }
    }
    mesh.instanceMatrix.needsUpdate = true;
    return mesh;
}
