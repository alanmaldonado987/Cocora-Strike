// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.
import * as THREE from 'three';
import { buildSphereScatter, createBandRing, createCurvedDecal, createCurvedTube, createCylinderX, createCylinderZ, createLatheAlongY, createPartGroup, createRoundedBox, finalizeWeaponModel, placeMesh, } from '../geometryHelpers.js';
/**
 * Módulo de granadas de mano.
 * Decisión de diseño: las tres comparten el mismo lenguaje de espoleta (cuello roscado,
 * cuerpo de espoleta, palanca-cuchara y pasador con anilla), pero cada una cambia el
 * cuerpo y los detalles de identificación, igual que en el arsenal real.
 */
/** Perfil torneado de un cuerpo esférico achatado con cuello plano superior. */
function sphereBodyProfile(radius, yScale, neckY, neckR) {
    const pts = [[-radius * yScale, 0.0008]];
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const ang = -Math.PI / 2 + t * Math.PI;
        const y = Math.sin(ang) * radius * yScale;
        if (y > neckY)
            break;
        pts.push([y, Math.max(0.001, Math.cos(ang) * radius)]);
    }
    pts.push([neckY, neckR], [neckY + 0.03, neckR]);
    return pts;
}
/** Conjunto reutilizable cuello roscado + cuerpo de espoleta. */
function buildFuzeStack(materials, neckY) {
    const g = new THREE.Group();
    // Cuello roscado (3 aros concéntricos simulan la rosca)
    placeMesh(g, new THREE.CylinderGeometry(0.085, 0.095, 0.09, 24), materials.gunmetal, [0, neckY + 0.04, 0]);
    for (let i = 0; i < 3; i++) {
        placeMesh(g, createBandRing(0.096, 0.011, 6, 22), materials.matteSteel, [0, neckY + 0.012 + i * 0.028, 0]);
    }
    // Cuerpo de espoleta torneado con cabeza hexagonal y tetón del percutor
    placeMesh(g, createLatheAlongY([
        [neckY + 0.08, 0.082],
        [neckY + 0.1, 0.096],
        [neckY + 0.17, 0.096],
        [neckY + 0.19, 0.072],
        [neckY + 0.26, 0.062],
        [neckY + 0.28, 0.03],
    ], 24), materials.matteSteel);
    placeMesh(g, new THREE.CylinderGeometry(0.105, 0.105, 0.045, 6), materials.gunmetal, [0, neckY + 0.125, 0]);
    return g;
}
/** Palanca-cuchara curvada que abraza el cuerpo hasta que se libera. */
function buildSafetyLever(materials, topY, bottomY, radius) {
    const g = new THREE.Group();
    const curve = createCurvedTube([
        [0.02, topY, 0],
        [radius * 0.55, topY - 0.015, 0],
        [radius * 0.98, topY - 0.09, 0],
        [radius * 1.02, (topY + bottomY) * 0.5, 0],
        [radius * 0.9, bottomY, 0],
    ], 0.032, 26, 6);
    curve.scale(1, 1, 2.1); // se aplana en Z: es una lámina metálica, no un alambre
    placeMesh(g, curve, materials.matteSteel);
    // Oreja superior remachada al cuerpo de la espoleta
    placeMesh(g, createRoundedBox(0.09, 0.05, 0.11, 0.014, 0.006), materials.matteSteel, [0.02, topY + 0.012, 0]);
    return g;
}
/** Pasador de seguridad con anilla de tracción. */
function buildPullRing(materials, y, x) {
    const g = new THREE.Group();
    const ring = new THREE.TorusGeometry(0.088, 0.014, 8, 22);
    ring.rotateY(Math.PI / 2);
    placeMesh(g, ring, materials.chromeSteel, [x - 0.2, y, 0]);
    // Pata doblada del pasador atravesando la espoleta
    const pin = createCurvedTube([
        [x - 0.13, y, 0],
        [x - 0.02, y, 0],
        [x + 0.05, y - 0.012, 0],
    ], 0.014, 10, 6);
    placeMesh(g, pin, materials.chromeSteel);
    placeMesh(g, createCylinderZ(0.013, 0.14, 10), materials.chromeSteel, [x + 0.02, y - 0.005, 0]);
    return g;
}
// ================================================================================
// 1. GRANADA DE FRAGMENTACIÓN M67
// ================================================================================
export function buildFragGrenadeModel(materials) {
    const cuerpo = createPartGroup('cuerpo', 'Cuerpo esférico de acero', [0, 0, 0]);
    const carga = createPartGroup('carga', 'Carga y malla de fragmentación', [0, -0.75, 0]);
    const espoleta = createPartGroup('espoleta', 'Espoleta M213', [0, 0.62, 0]);
    const palanca = createPartGroup('palanca', 'Palanca-cuchara', [0.62, 0.3, 0]);
    const pasador = createPartGroup('pasador', 'Pasador y anilla', [-0.5, 0.55, 0.4]);
    const R = 0.3;
    const bodyProfile = sphereBodyProfile(R, 0.95, 0.235, 0.095);
    placeMesh(cuerpo.group, createLatheAlongY(bodyProfile, 34), materials.olivePaint);
    // Costura de estampación ecuatorial + banda de identificación amarilla
    placeMesh(cuerpo.group, createBandRing(R * 0.995, 0.012, 8, 34), materials.gunmetal, [0, 0, 0]);
    placeMesh(cuerpo.group, createBandRing(R * 0.93, 0.016, 8, 34), materials.hazardYellow, [0, 0.1, 0]);
    // Calcomanía estarcida en el ecuador, donde el radio de la esfera coincide con el
    // del cilindro de la calcomanía (evita que la etiqueta "flote" en los bordes)
    placeMesh(cuerpo.group, createCurvedDecal(R * 1.004, 0.13, Math.PI * 0.62, 22), materials.decalFrag, [0, 0, 0]);
    // Carga interna: núcleo de explosivo + malla de fragmentación instanciada
    placeMesh(carga.group, new THREE.SphereGeometry(0.2, 22, 16), materials.plasticExplosive, [0, -0.01, 0]);
    const frag = buildSphereScatter({
        geometry: new THREE.BoxGeometry(0.036, 0.036, 0.026),
        material: materials.matteSteel,
        radius: 0.245,
        rings: 9,
        perRing: 20,
        yScale: 0.95,
    });
    frag.position.y = -0.005;
    carga.group.add(frag);
    placeMesh(carga.group, new THREE.CylinderGeometry(0.045, 0.045, 0.2, 14), materials.brass, [0, 0.18, 0]);
    espoleta.group.add(buildFuzeStack(materials, 0.235));
    palanca.group.add(buildSafetyLever(materials, 0.47, 0.06, R));
    pasador.group.add(buildPullRing(materials, 0.42, 0.02));
    return finalizeWeaponModel([cuerpo, carga, espoleta, palanca, pasador], 2.1, [0, 0.52, 0]);
}
// ================================================================================
// 2. GRANADA ATURDIDORA (FLASH-BANG)
// ================================================================================
export function buildStunGrenadeModel(materials) {
    const cuerpo = createPartGroup('cuerpo', 'Cuerpo tubular de aluminio', [0, 0, 0]);
    const orificios = createPartGroup('orificios', 'Corona de orificios de venteo', [0, 0.5, 0.6]);
    const espoleta = createPartGroup('espoleta', 'Espoleta de doble retardo', [0, 0.7, 0]);
    const palanca = createPartGroup('palanca', 'Palanca-cuchara', [0.62, 0.34, 0]);
    const pasador = createPartGroup('pasador', 'Pasador y anilla doble', [-0.55, 0.6, 0.42]);
    const R = 0.155;
    const H = 0.92; // 9,2 cm de cuerpo: con la espoleta ronda los 13 cm reales
    // Cuerpo torneado con bordes rebordeados arriba y abajo (chapa embutida)
    placeMesh(cuerpo.group, createLatheAlongY([
        [-H / 2, 0.001],
        [-H / 2, R * 0.86],
        [-H / 2 + 0.03, R],
        [H / 2 - 0.05, R],
        [H / 2 - 0.02, R * 0.92],
        [H / 2, R * 0.62],
        [H / 2 + 0.02, 0.09],
    ], 30), materials.matteSteel);
    // Tapas inferior y superior con chaflán y remaches centrales
    placeMesh(cuerpo.group, new THREE.CylinderGeometry(R * 0.9, R * 0.82, 0.045, 26), materials.gunmetal, [0, -H / 2 + 0.01, 0]);
    placeMesh(cuerpo.group, new THREE.CylinderGeometry(0.12, 0.13, 0.05, 24), materials.gunmetal, [0, H / 2 + 0.02, 0]);
    // Dos coronas de orificios de venteo (instanciadas) + banda amarilla de aviso
    const holeGeom = createCylinderZ(0.026, 0.05, 10);
    for (const [row, y] of [
        [0, -0.26],
        [1, 0.06],
    ]) {
        const count = 10;
        const inst = new THREE.InstancedMesh(holeGeom, materials.darkBore, count);
        const dummy = new THREE.Object3D();
        for (let i = 0; i < count; i++) {
            const a = ((i + row * 0.5) / count) * Math.PI * 2;
            dummy.position.set(Math.cos(a) * R, y, Math.sin(a) * R);
            dummy.rotation.set(Math.PI / 2, 0, -a);
            dummy.updateMatrix();
            inst.setMatrixAt(i, dummy.matrix);
        }
        inst.instanceMatrix.needsUpdate = true;
        orificios.group.add(inst);
    }
    placeMesh(cuerpo.group, createBandRing(R * 1.002, 0.018, 8, 30), materials.hazardYellow, [0, 0.3, 0]);
    placeMesh(cuerpo.group, createCurvedDecal(R * 1.006, 0.34, Math.PI * 0.8, 24), materials.decalFlash, [0, -0.08, 0]);
    espoleta.group.add(buildFuzeStack(materials, H / 2 + 0.02));
    palanca.group.add(buildSafetyLever(materials, H / 2 + 0.26, -0.12, R));
    pasador.group.add(buildPullRing(materials, H / 2 + 0.21, 0.02));
    return finalizeWeaponModel([cuerpo, orificios, espoleta, palanca, pasador], 2.7, [0, H / 2 + 0.32, 0]);
}
// ================================================================================
// 3. GRANADA DE HUMO M18
// ================================================================================
export function buildSmokeGrenadeModel(materials) {
    const bote = createPartGroup('bote', 'Bote de chapa con costuras', [0, 0, 0]);
    const tapa = createPartGroup('tapa', 'Tapa emisora de humo', [0, 0.62, 0]);
    const ignitor = createPartGroup('ignitor', 'Ignitor de fricción y anilla', [0, 0.85, 0.3]);
    const etiqueta = createPartGroup('etiqueta', 'Etiqueta y cinta de sellado', [0.6, 0.05, 0.55]);
    const R = 0.16;
    const H = 1.24; // 12,4 cm de bote: con tapa e ignitor se acerca a los 14,6 cm del M18
    placeMesh(bote.group, new THREE.CylinderGeometry(R, R, H, 32, 1, true), materials.olivePaint);
    // Costuras enrolladas superior e inferior (rasgo inconfundible del bote de chapa)
    placeMesh(bote.group, createBandRing(R, 0.018, 8, 30), materials.gunmetal, [0, H / 2 - 0.01, 0]);
    placeMesh(bote.group, createBandRing(R, 0.018, 8, 30), materials.gunmetal, [0, -H / 2 + 0.01, 0]);
    placeMesh(bote.group, new THREE.CylinderGeometry(R, R * 0.94, 0.03, 30), materials.gunmetal, [0, -H / 2 - 0.01, 0]);
    // Tapa azul identificativa con cuatro orificios emisores y disco central
    placeMesh(tapa.group, new THREE.CylinderGeometry(R * 1.01, R * 1.01, 0.05, 30), materials.smokeBlue, [0, H / 2 + 0.02, 0]);
    const ventGeom = new THREE.CylinderGeometry(0.03, 0.03, 0.08, 12);
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        placeMesh(tapa.group, ventGeom, materials.darkBore, [Math.cos(a) * R * 0.6, H / 2 + 0.03, Math.sin(a) * R * 0.6]);
    }
    placeMesh(tapa.group, new THREE.CylinderGeometry(0.052, 0.058, 0.06, 18), materials.matteSteel, [0, H / 2 + 0.06, 0]);
    // Ignitor de fricción: espárrago central + anilla de alambre (sin palanca, como el M18 real)
    placeMesh(ignitor.group, new THREE.CylinderGeometry(0.026, 0.026, 0.09, 14), materials.brass, [0, H / 2 + 0.11, 0]);
    const wireRing = new THREE.TorusGeometry(0.075, 0.011, 8, 20);
    wireRing.rotateY(Math.PI / 2);
    placeMesh(ignitor.group, wireRing, materials.chromeSteel, [-0.14, H / 2 + 0.13, 0]);
    placeMesh(ignitor.group, createCylinderX(0.011, 0.011, 0.14, 8), materials.chromeSteel, [-0.05, H / 2 + 0.13, 0]);
    // Etiqueta envolvente + banda de cinta americana que la sujeta
    placeMesh(etiqueta.group, createCurvedDecal(R * 1.006, 0.62, Math.PI * 1.05, 28), materials.decalSmoke, [0, -0.08, 0]);
    placeMesh(etiqueta.group, createBandRing(R * 1.02, 0.014, 8, 30), materials.ductTape, [0, -0.46, 0]);
    return finalizeWeaponModel([bote, tapa, ignitor, etiqueta], 3.1, [0, H / 2 + 0.1, 0]);
}
