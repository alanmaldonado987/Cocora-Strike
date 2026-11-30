// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.
import * as THREE from 'three';
import { createBandRing, createCurvedTube, createCylinderX, createCylinderZ, createDecalPlane, createHelixTube, createLatheAlongX, createPartGroup, createRoundedBox, finalizeWeaponModel, placeMesh, scaleWeaponParts, } from '../geometryHelpers.js';
/**
 * Módulo de cargas explosivas.
 * Decisión de diseño: se modela por capas (contenedor -> carga -> iniciación -> sujeción)
 * para que el despiece muestre el mecanismo completo, igual que en las armas de fuego
 * se separan cañón, cargador y mecanismos.
 */
// ================================================================================
// 1. BOMBA DE TUBO CON TEMPORIZADOR
// ================================================================================
export function buildPipeBombModel(materials) {
    const tubo = createPartGroup('tubo', 'Tubo de acero galvanizado', [0, 0, 0]);
    const tapones = createPartGroup('tapones', 'Tapones roscados', [0, 0.62, 0]);
    const relleno = createPartGroup('relleno', 'Relleno de pólvora y metralla', [0, -0.85, 0]);
    const temporizador = createPartGroup('temporizador', 'Temporizador digital', [0.15, 0.9, 0.4]);
    const cableado = createPartGroup('cableado', 'Cableado y batería', [-0.55, 0.62, 0.55]);
    const sujecion = createPartGroup('sujecion', 'Cinta adhesiva y etiqueta', [0.65, -0.15, -0.55]);
    const R = 0.13;
    const L = 1.05;
    // Tubo con pared visible (cilindro abierto) y ánima oscura interior
    const outer = new THREE.CylinderGeometry(R, R, L, 30, 1, true);
    outer.rotateZ(Math.PI / 2);
    placeMesh(tubo.group, outer, materials.galvanizedPipe);
    const inner = new THREE.CylinderGeometry(R * 0.88, R * 0.88, L * 0.99, 26, 1, true);
    inner.rotateZ(Math.PI / 2);
    const innerMesh = placeMesh(tubo.group, inner, materials.darkBore);
    innerMesh.material = materials.darkBore;
    // Cordón de soldadura longitudinal
    placeMesh(tubo.group, createRoundedBox(L, 0.02, 0.03, 0.008, 0.004), materials.rustedSteel, [0, R - 0.004, 0]);
    // Tapones roscados torneados en ambos extremos
    for (const sign of [-1, 1]) {
        const cap = createLatheAlongX([
            [0, 0.001],
            [0, R * 0.99],
            [0.03, R * 0.99],
            [0.05, R * 0.82],
            [0.09, R * 0.8],
            [0.11, R * 0.5],
            [0.12, 0.001],
        ], 26);
        const capMesh = placeMesh(tapones.group, cap, materials.rustedSteel, [(sign * L) / 2, 0, 0]);
        if (sign < 0)
            capMesh.rotation.z = Math.PI;
        // Hexágono de llave en la cara exterior
        const hex = new THREE.CylinderGeometry(R * 0.55, R * 0.55, 0.06, 6);
        hex.rotateZ(Math.PI / 2);
        placeMesh(tapones.group, hex, materials.galvanizedPipe, [(sign * L) / 2 + sign * 0.11, 0, 0]);
    }
    // Relleno: pólvora granulada + clavos de metralla instanciados alrededor
    const powder = new THREE.CylinderGeometry(R * 0.85, R * 0.85, L * 0.8, 24);
    powder.rotateZ(Math.PI / 2);
    placeMesh(relleno.group, powder, materials.powderDark);
    const nailGeom = createCylinderX(0.012, 0.006, 0.14, 6);
    const nailRows = 8;
    const nailCols = 9;
    const nails = new THREE.InstancedMesh(nailGeom, materials.chromeSteel, nailRows * nailCols);
    const dummy = new THREE.Object3D();
    let n = 0;
    for (let i = 0; i < nailRows; i++) {
        for (let j = 0; j < nailCols; j++) {
            const a = (j / nailCols) * Math.PI * 2 + (i % 2) * 0.3;
            dummy.position.set(-0.42 + i * 0.12, Math.sin(a) * (R + 0.055), Math.cos(a) * (R + 0.055));
            dummy.rotation.set(a, 0, 0);
            dummy.updateMatrix();
            nails.setMatrixAt(n++, dummy.matrix);
        }
    }
    nails.instanceMatrix.needsUpdate = true;
    relleno.group.add(nails);
    // Temporizador: carcasa, pantalla LCD emisiva, botonera y zumbador
    const timerBody = createRoundedBox(0.42, 0.16, 0.3, 0.03, 0.014);
    placeMesh(temporizador.group, timerBody, materials.polymerDark, [0.08, R + 0.1, 0]);
    placeMesh(temporizador.group, createDecalPlane(0.26, 0.1), materials.timerScreen, [0.08, R + 0.1, 0.152]);
    const keyGeom = new THREE.CylinderGeometry(0.018, 0.018, 0.016, 10);
    for (let i = 0; i < 4; i++) {
        placeMesh(temporizador.group, keyGeom, materials.plasticWhite, [-0.06 + i * 0.055, R + 0.185, 0.06]);
    }
    placeMesh(temporizador.group, new THREE.SphereGeometry(0.016, 10, 8), materials.ledRed, [0.24, R + 0.185, 0.06]);
    // Batería de 9 V con bornes y cableado curvado hasta el tapón
    placeMesh(temporizador.group, createRoundedBox(0.2, 0.11, 0.16, 0.014, 0.008), materials.polymerAccent, [-0.24, R + 0.09, 0]);
    placeMesh(temporizador.group, new THREE.CylinderGeometry(0.018, 0.018, 0.03, 10), materials.brass, [-0.3, R + 0.155, 0]);
    placeMesh(temporizador.group, new THREE.CylinderGeometry(0.014, 0.014, 0.03, 10), materials.brass, [-0.19, R + 0.155, 0]);
    const wireA = createCurvedTube([
        [-0.3, R + 0.16, 0],
        [-0.36, R + 0.12, 0.12],
        [-0.5, R * 0.4, 0.14],
        [-0.56, -R * 0.3, 0.06],
    ], 0.014, 20, 6);
    placeMesh(cableado.group, wireA, materials.wireRed);
    const wireB = createCurvedTube([
        [-0.19, R + 0.16, 0],
        [-0.08, R + 0.14, 0.14],
        [0.3, R * 0.6, 0.16],
        [0.52, R * 0.1, 0.1],
        [0.56, -R * 0.4, 0.02],
    ], 0.014, 24, 6);
    placeMesh(cableado.group, wireB, materials.wireBlack);
    // Detonador eléctrico insertado en el tapón derecho
    placeMesh(cableado.group, createCylinderX(0.03, 0.03, 0.16, 12), materials.copperJacket, [0.6, -R * 0.4, 0]);
    // Cinta americana envolviendo el conjunto + etiqueta de peligro
    for (const x of [-0.28, 0.32]) {
        const band = new THREE.CylinderGeometry(R * 1.03, R * 1.03, 0.13, 26, 1, true);
        band.rotateZ(Math.PI / 2);
        placeMesh(sujecion.group, band, materials.ductTape, [x, 0, 0]);
    }
    placeMesh(sujecion.group, createBandRing(R * 1.05, 0.012, 6, 24), materials.ductTape, [0.02, 0, 0], [0, 0, Math.PI / 2]);
    placeMesh(sujecion.group, createDecalPlane(0.34, 0.17), materials.decalHazard, [0.02, R * 0.55, R * 0.92], [-0.5, 0, 0]);
    return finalizeWeaponModel([tubo, tapones, relleno, temporizador, cableado, sujecion], 2.6, [0.62, -R * 0.4, 0]);
}
// ================================================================================
// 2. BOMBA DE MOCHILA (CARGA SATCHEL)
// ================================================================================
export function buildSatchelBombModel(materials) {
    const bolsa = createPartGroup('bolsa', 'Bolsa de lona encerada', [0, 0, 0]);
    const solapa = createPartGroup('solapa', 'Solapa y hebillas', [0, 0.45, 0.75]);
    const bloques = createPartGroup('bloques', 'Bloques de explosivo C-4', [0, 1.0, 0]);
    const detonador = createPartGroup('detonador', 'Detonador y cordón', [-0.75, 0.6, 0.5]);
    const correas = createPartGroup('correas', 'Correas de transporte', [0, -0.25, -0.85]);
    // Cuerpo de la bolsa: caja redondeada ligeramente aplastada
    placeMesh(bolsa.group, createRoundedBox(1.15, 0.8, 0.5, 0.11, 0.04), materials.canvasCloth);
    // Costuras laterales y refuerzos de esquina
    for (const z of [-0.245, 0.245]) {
        placeMesh(bolsa.group, createRoundedBox(1.06, 0.03, 0.02, 0.008, 0.004), materials.strapWebbing, [0, 0.33, z]);
        placeMesh(bolsa.group, createRoundedBox(1.06, 0.03, 0.02, 0.008, 0.004), materials.strapWebbing, [0, -0.33, z]);
    }
    // Bolsillo frontal para el detonador
    placeMesh(bolsa.group, createRoundedBox(0.42, 0.3, 0.14, 0.05, 0.02), materials.canvasCloth, [0.28, -0.14, 0.29]);
    // Solapa curvada sobre el frente con dos hebillas metálicas
    const flap = createCurvedTube([
        [-0.56, 0.4, 0.05],
        [-0.2, 0.42, 0.2],
        [0.2, 0.42, 0.2],
        [0.56, 0.4, 0.05],
    ], 0.16, 18, 8);
    flap.scale(1, 0.34, 1);
    placeMesh(solapa.group, flap, materials.canvasCloth, [0, 0.02, 0.16]);
    placeMesh(solapa.group, createRoundedBox(1.12, 0.34, 0.06, 0.04, 0.016), materials.canvasCloth, [0, 0.2, 0.28]);
    for (const x of [-0.3, 0.3]) {
        placeMesh(solapa.group, createRoundedBox(0.1, 0.16, 0.05, 0.02, 0.008), materials.brass, [x, -0.02, 0.3]);
        placeMesh(solapa.group, createRoundedBox(0.07, 0.2, 0.03, 0.012, 0.006), materials.strapWebbing, [x, 0.14, 0.31]);
    }
    // Tres bloques de C-4 con envoltorio y estarcido, apilados dentro de la bolsa
    for (let i = 0; i < 3; i++) {
        const bx = -0.34 + i * 0.34;
        placeMesh(bloques.group, createRoundedBox(0.3, 0.44, 0.34, 0.03, 0.014), materials.plasticExplosive, [bx, 0.02, 0]);
        placeMesh(bloques.group, createRoundedBox(0.32, 0.09, 0.36, 0.012, 0.006), materials.ductTape, [bx, 0.02, 0]);
        placeMesh(bloques.group, createDecalPlane(0.24, 0.06), materials.decalC4, [bx, 0.16, 0.172]);
    }
    // Pozo del detonador abierto en el bloque central
    placeMesh(bloques.group, new THREE.CylinderGeometry(0.03, 0.03, 0.12, 12), materials.darkBore, [0, 0.22, 0]);
    // Detonador: cápsula de latón, cordón Bickford en hélice y pinza de cobre
    placeMesh(detonador.group, new THREE.CylinderGeometry(0.032, 0.032, 0.19, 16), materials.brass, [0.02, 0.34, 0]);
    placeMesh(detonador.group, new THREE.CylinderGeometry(0.036, 0.036, 0.03, 16), materials.copperJacket, [0.02, 0.44, 0]);
    const coil = createHelixTube({
        turns: 3.4,
        height: 0.5,
        coilRadius: 0.17,
        wireRadius: 0.022,
        taper: 0.85,
        segmentsPerTurn: 16,
    });
    placeMesh(detonador.group, coil, materials.fuseRope, [-0.34, 0.3, 0.1], [Math.PI / 2.3, 0, 0.3]);
    // Punta encendida de la mecha
    placeMesh(detonador.group, new THREE.SphereGeometry(0.03, 12, 10), materials.emberGlow, [-0.6, 0.52, 0.16]);
    placeMesh(detonador.group, createCylinderZ(0.012, 0.2, 8), materials.copperWire, [0.02, 0.24, 0]);
    // Correas acolchadas con hebilla de ajuste
    for (const z of [-0.2, 0.2]) {
        const strap = createCurvedTube([
            [-0.45, 0.34, z],
            [-0.55, 0.0, z * 1.5],
            [-0.45, -0.36, z],
            [0.45, -0.36, z],
            [0.55, 0.0, z * 1.5],
            [0.45, 0.34, z],
        ], 0.05, 34, 6);
        strap.scale(1, 1, 0.42);
        placeMesh(correas.group, strap, materials.strapWebbing, [0, 0, -0.12]);
    }
    placeMesh(correas.group, createRoundedBox(0.16, 0.12, 0.1, 0.02, 0.008), materials.matteSteel, [0.42, -0.36, -0.16]);
    // Reescalado al tamaño real de una carga satchel de 1,7 kg de C-4
    const S = 2.1;
    const parts = [bolsa, solapa, bloques, detonador, correas];
    scaleWeaponParts(parts, S);
    return finalizeWeaponModel(parts, 6.5, [0.02 * S, 0.48 * S, 0]);
}
