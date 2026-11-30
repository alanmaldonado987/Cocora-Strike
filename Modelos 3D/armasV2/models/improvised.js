// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.
import * as THREE from 'three';
import { createBandRing, createCurvedTube, createCurvedDecal, createCylinderX, createCylinderZ, createDecalPlane, createHelixTube, createLatheAlongY, createPartGroup, createRoundedBox, finalizeWeaponModel, placeMesh, scaleWeaponParts, } from '../geometryHelpers.js';
/**
 * Armas caseras e incendiarias.
 * Decisión de diseño: aquí el realismo viene de la imperfección. Se usan materiales
 * oxidados y de ferretería (abrazaderas, manguitos hexagonales, cinta) frente al
 * acabado militar del resto del arsenal, y las mechas llevan punta emisiva (emberGlow)
 * que el bloom del post-proceso convierte en brasa viva.
 */
/** Abrazadera de tornillo sin fin: aro de fleje + carcasa del tornillo. */
function buildHoseClamp(materials, radius) {
    const g = new THREE.Group();
    const band = new THREE.CylinderGeometry(radius, radius, 0.075, 26, 1, true);
    band.rotateZ(Math.PI / 2);
    placeMesh(g, band, materials.chromeSteel);
    // Ranuras del fleje instanciadas alrededor
    const slot = new THREE.BoxGeometry(0.012, 0.05, 0.014);
    const count = 22;
    const inst = new THREE.InstancedMesh(slot, materials.matteSteel, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        dummy.position.set(0, Math.sin(a) * radius, Math.cos(a) * radius);
        dummy.rotation.set(a, 0, 0);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    g.add(inst);
    // Carcasa y cabeza del tornillo
    placeMesh(g, createRoundedBox(0.1, 0.09, 0.11, 0.016, 0.008), materials.chromeSteel, [0, radius + 0.04, 0]);
    placeMesh(g, createCylinderX(0.026, 0.026, 0.11, 10), materials.matteSteel, [0.05, radius + 0.045, 0]);
    return g;
}
// ================================================================================
// 1. BOMBA CASERA DE TUBERÍA CON MECHA
// ================================================================================
export function buildImprovisedPipeBombModel(materials) {
    const tubo = createPartGroup('tubo', 'Tubo de fontanería oxidado', [0, 0, 0]);
    const racores = createPartGroup('racores', 'Racores y tapones hexagonales', [0, 0.6, 0]);
    const relleno = createPartGroup('relleno', 'Pólvora negra y perdigones', [0, -0.8, 0]);
    const mecha = createPartGroup('mecha', 'Mecha trenzada encendida', [0.45, 0.85, 0.3]);
    const cinta = createPartGroup('cinta', 'Abrazaderas y cinta', [0.7, -0.1, -0.5]);
    const R = 0.115;
    const L = 0.78;
    const body = new THREE.CylinderGeometry(R, R, L, 28, 1, true);
    body.rotateZ(Math.PI / 2);
    placeMesh(tubo.group, body, materials.rustedSteel);
    const bore = new THREE.CylinderGeometry(R * 0.86, R * 0.86, L, 24, 1, true);
    bore.rotateZ(Math.PI / 2);
    placeMesh(tubo.group, bore, materials.darkBore);
    // Rosca visible en los extremos del tubo
    for (const sign of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
            placeMesh(tubo.group, createBandRing(R * 1.01, 0.008, 6, 22), materials.castIron, [sign * (L / 2 - 0.03 - i * 0.032), 0, 0], [0, 0, Math.PI / 2]);
        }
    }
    // Manguito hexagonal a un lado y tapón ciego al otro
    const coupling = new THREE.CylinderGeometry(R * 1.18, R * 1.18, 0.14, 6);
    coupling.rotateZ(Math.PI / 2);
    placeMesh(racores.group, coupling, materials.galvanizedPipe, [-L / 2 - 0.04, 0, 0]);
    const plug = new THREE.CylinderGeometry(R * 1.1, R * 1.02, 0.1, 6);
    plug.rotateZ(Math.PI / 2);
    placeMesh(racores.group, plug, materials.castIron, [L / 2 + 0.03, 0, 0]);
    // Niple superior por donde entra la mecha
    placeMesh(racores.group, new THREE.CylinderGeometry(0.05, 0.055, 0.11, 14), materials.galvanizedPipe, [0.22, R + 0.03, 0]);
    placeMesh(racores.group, new THREE.CylinderGeometry(0.028, 0.028, 0.06, 12), materials.darkBore, [0.22, R + 0.09, 0]);
    // Relleno: pólvora + perdigones de plomo instanciados
    const powder = new THREE.CylinderGeometry(R * 0.83, R * 0.83, L * 0.86, 22);
    powder.rotateZ(Math.PI / 2);
    placeMesh(relleno.group, powder, materials.powderDark);
    const pelletGeom = new THREE.SphereGeometry(0.024, 8, 6);
    const rows = 9;
    const cols = 7;
    const pellets = new THREE.InstancedMesh(pelletGeom, materials.matteSteel, rows * cols);
    const dummy = new THREE.Object3D();
    let k = 0;
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
            const a = (j / cols) * Math.PI * 2 + (i % 2) * 0.45;
            const rr = R * 0.92;
            dummy.position.set(-0.32 + i * 0.08, Math.sin(a) * rr, Math.cos(a) * rr);
            dummy.updateMatrix();
            pellets.setMatrixAt(k++, dummy.matrix);
        }
    }
    pellets.instanceMatrix.needsUpdate = true;
    relleno.group.add(pellets);
    // Mecha: tramo recto que sale del niple y cae en curva, con brasa en la punta
    const fusePath = createCurvedTube([
        [0.22, R + 0.06, 0],
        [0.22, R + 0.24, 0.02],
        [0.3, R + 0.4, 0.08],
        [0.46, R + 0.46, 0.12],
        [0.58, R + 0.4, 0.1],
    ], 0.022, 26, 8);
    placeMesh(mecha.group, fusePath, materials.fuseRope);
    placeMesh(mecha.group, new THREE.SphereGeometry(0.036, 12, 10), materials.emberGlow, [0.59, R + 0.395, 0.1]);
    // Trenzado suelto del extremo
    placeMesh(mecha.group, createHelixTube({ turns: 2.2, height: 0.12, coilRadius: 0.016, wireRadius: 0.006, segmentsPerTurn: 10 }), materials.fuseRope, [0.6, R + 0.36, 0.1], [0, 0, -1.2]);
    // Abrazaderas de ferretería y vueltas de cinta americana
    const clampA = buildHoseClamp(materials, R * 1.06);
    clampA.position.set(-0.2, 0, 0);
    cinta.group.add(clampA);
    const clampB = buildHoseClamp(materials, R * 1.06);
    clampB.position.set(0.34, 0, 0);
    cinta.group.add(clampB);
    for (const x of [-0.02, 0.08]) {
        const tape = new THREE.CylinderGeometry(R * 1.09, R * 1.09, 0.08, 24, 1, true);
        tape.rotateZ(Math.PI / 2);
        placeMesh(cinta.group, tape, materials.ductTape, [x, 0, 0]);
    }
    placeMesh(cinta.group, createDecalPlane(0.28, 0.14), materials.decalHazard, [-0.02, R * 0.5, R * 1.02], [-0.55, 0, 0]);
    return finalizeWeaponModel([tubo, racores, relleno, mecha, cinta], 2.3, [0.59, R + 0.4, 0.1]);
}
// ================================================================================
// 2. CARGA IMPROVISADA CON CINTA ADHESIVA
// ================================================================================
export function buildTapeIedModel(materials) {
    const paquetes = createPartGroup('paquetes', 'Paquetes de carga agrupados', [0, 0, 0]);
    const cinta = createPartGroup('cinta', 'Vendas de cinta americana', [0, 0.72, 0.35]);
    const telefono = createPartGroup('telefono', 'Teléfono detonador', [0.25, 1.05, 0.55]);
    const cableado = createPartGroup('cableado', 'Cableado y detonadores', [-0.65, 0.55, 0.5]);
    // Tres tubos agrupados en haz triangular
    const R = 0.1;
    const L = 0.66;
    const positions = [
        [0, R * 1.02],
        [-R * 1.05, -R * 0.55],
        [R * 1.05, -R * 0.55],
    ];
    for (const [pz, py] of positions) {
        const tube = new THREE.CylinderGeometry(R, R, L, 24, 1, true);
        tube.rotateZ(Math.PI / 2);
        placeMesh(paquetes.group, tube, materials.rustedSteel, [0, py, pz]);
        for (const sign of [-1, 1]) {
            const cap = new THREE.CylinderGeometry(R * 1.05, R * 1.05, 0.05, 20);
            cap.rotateZ(Math.PI / 2);
            placeMesh(paquetes.group, cap, materials.castIron, [(sign * L) / 2, py, pz]);
        }
        // Bloque de masilla en el tubo superior
        if (py > 0) {
            placeMesh(paquetes.group, createRoundedBox(0.34, 0.14, 0.24, 0.02, 0.01), materials.plasticExplosive, [0, py + R * 1.4, pz]);
        }
    }
    // Cuatro vendas de cinta que atan el haz (una está despegada y curvada)
    for (const x of [-0.24, -0.08, 0.1, 0.26]) {
        const wrap = new THREE.CylinderGeometry(R * 2.35, R * 2.35, 0.1, 26, 1, true, 0, Math.PI * 1.72);
        wrap.rotateZ(Math.PI / 2);
        placeMesh(cinta.group, wrap, materials.ductTape, [x, 0.02, 0], [0.3, 0, 0]);
    }
    const looseTape = createCurvedTube([
        [0.26, R * 2.2, 0.02],
        [0.4, R * 2.9, 0.16],
        [0.56, R * 2.4, 0.3],
        [0.62, R * 1.4, 0.34],
    ], 0.05, 20, 4);
    looseTape.scale(1, 1, 0.22);
    placeMesh(cinta.group, looseTape, materials.ductTape);
    // Teléfono atado encima: carcasa, pantalla emisiva, antena y LED
    placeMesh(telefono.group, createRoundedBox(0.26, 0.44, 0.075, 0.03, 0.014), materials.polymerDark, [0.02, R * 3.3, 0.05], [0.22, 0, 0]);
    placeMesh(telefono.group, createDecalPlane(0.2, 0.34), materials.phoneScreen, [0.02, R * 3.34, 0.098], [0.22, 0, 0]);
    placeMesh(telefono.group, new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8), materials.matteSteel, [-0.09, R * 3.9, 0.02], [0.3, 0, 0.2]);
    placeMesh(telefono.group, new THREE.SphereGeometry(0.014, 10, 8), materials.ledRed, [0.11, R * 3.86, 0.06]);
    // Cincha que sujeta el teléfono al haz
    const strap = createBandRing(R * 2.4, 0.026, 6, 26);
    strap.scale(1, 1.25, 1);
    placeMesh(telefono.group, strap, materials.electricalTape, [0.02, 0.06, 0.02], [0, 0, Math.PI / 2]);
    // Cables del teléfono a cada detonador + cápsulas de cobre
    for (const [pz, py] of positions) {
        const wire = createCurvedTube([
            [0.02, R * 3.05, 0.06],
            [0.2, R * 2.2, pz * 0.8],
            [0.3, R * 1.2, pz * 1.1],
            [0.34, py, pz * 0.9],
        ], 0.011, 18, 6);
        placeMesh(cableado.group, wire, py > 0 ? materials.wireRed : materials.wireBlack);
        placeMesh(cableado.group, createCylinderZ(0.022, 0.1, 10), materials.copperJacket, [0.34, py, pz * 0.72], [Math.PI / 2, 0, 0]);
    }
    placeMesh(cableado.group, createCylinderX(0.014, 0.014, 0.22, 8), materials.copperWire, [0.42, -R * 0.5, 0]);
    // Reescalado al tamaño físico real del artefacto (16 × 13 × 9 cm)
    const S = 1.55;
    const parts = [paquetes, cinta, telefono, cableado];
    scaleWeaponParts(parts, S);
    return finalizeWeaponModel(parts, 3.7, [0.02 * S, R * 3.6 * S, 0.06 * S]);
}
// ================================================================================
// 3. CÓCTEL MOLOTOV
// ================================================================================
export function buildMolotovModel(materials) {
    const botella = createPartGroup('botella', 'Botella de vidrio', [0, 0, 0]);
    const combustible = createPartGroup('combustible', 'Combustible interior', [0, -0.95, 0]);
    const mecha = createPartGroup('mecha', 'Trapo-mecha encendido', [0.5, 0.85, 0.25]);
    const sello = createPartGroup('sello', 'Sello de cera y cinta', [0, 0.55, 0]);
    const etiqueta = createPartGroup('etiqueta', 'Etiqueta de papel', [0.62, 0.05, 0.5]);
    // Perfil torneado clásico: base, cuerpo, hombro, cuello y labio
    const outer = [
        [0, 0.0008],
        [0, 0.185],
        [0.03, 0.196],
        [0.6, 0.196],
        [0.66, 0.19],
        [0.78, 0.148],
        [0.86, 0.092],
        [0.9, 0.078],
        [1.04, 0.078],
        [1.06, 0.093],
        [1.1, 0.093],
        [1.1, 0.058],
        [1.03, 0.058],
    ];
    placeMesh(botella.group, createLatheAlongY(outer, 34), materials.glassAmber);
    // Fondo grueso (punt) y boca oscura
    placeMesh(botella.group, new THREE.CylinderGeometry(0.17, 0.185, 0.03, 30), materials.glassAmber, [0, 0.03, 0]);
    placeMesh(botella.group, new THREE.CylinderGeometry(0.056, 0.056, 0.02, 22), materials.darkBore, [0, 1.03, 0]);
    // Estrías verticales del molde en el cuello
    for (let i = 0; i < 3; i++) {
        placeMesh(botella.group, createBandRing(0.079, 0.006, 6, 24), materials.glassAmber, [0, 0.93 + i * 0.035, 0]);
    }
    // Combustible: mismo perfil recortado a 0,72 con superficie superior plana
    placeMesh(combustible.group, createLatheAlongY([
        [0.02, 0.0008],
        [0.02, 0.178],
        [0.05, 0.186],
        [0.6, 0.186],
        [0.66, 0.18],
        [0.72, 0.155],
        [0.72, 0.0008],
    ], 30), materials.liquidFuel);
    // Trapo: sale del cuello, cae por el hombro y termina en brasa
    const rag = createCurvedTube([
        [0, 0.9, 0],
        [0, 1.14, 0],
        [0.02, 1.26, 0.03],
        [0.12, 1.32, 0.08],
        [0.26, 1.28, 0.1],
        [0.34, 1.18, 0.08],
    ], 0.036, 30, 8);
    placeMesh(mecha.group, rag, materials.ragCloth);
    // Nudo apretado en la boca y punta carbonizada con brasa
    placeMesh(mecha.group, new THREE.SphereGeometry(0.05, 12, 10), materials.ragCloth, [0, 1.13, 0]);
    placeMesh(mecha.group, new THREE.SphereGeometry(0.045, 12, 10), materials.emberGlow, [0.35, 1.16, 0.08]);
    // Hilachas del trapo
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        placeMesh(mecha.group, createCylinderX(0.008, 0.004, 0.07, 6), materials.ragCloth, [0.37 + Math.cos(a) * 0.02, 1.14 + Math.sin(a) * 0.03, 0.08 + Math.sin(a) * 0.03], [a, 0.4, 0.3]);
    }
    // Sello de cera sobre el labio y vuelta de cinta aislante en el cuello
    placeMesh(sello.group, createLatheAlongY([
        [1.05, 0.098],
        [1.09, 0.104],
        [1.13, 0.088],
        [1.15, 0.05],
    ], 26), materials.markingRed);
    const tapeBand = new THREE.CylinderGeometry(0.084, 0.084, 0.07, 24, 1, true);
    placeMesh(sello.group, tapeBand, materials.electricalTape, [0, 0.98, 0]);
    // Etiqueta de papel envolviendo el cuerpo
    placeMesh(etiqueta.group, createCurvedDecal(0.199, 0.26, Math.PI * 1.0, 28), materials.decalMolotov, [0, 0.32, 0]);
    // Una botella de 1 L mide ~27 cm: se reescala el conjunto al tamaño real
    const S = 1.95;
    const parts = [botella, combustible, mecha, sello, etiqueta];
    scaleWeaponParts(parts, S);
    return finalizeWeaponModel(parts, 5.1, [0.35 * S, 1.2 * S, 0.08 * S]);
}
