// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.
import * as THREE from 'three';
import { buildPicatinnyRail, createCurvedTube, createCylinderZ, createCurvedDecal, createLatheAlongX, createPartGroup, createRoundedBox, finalizeWeaponModel, placeMesh, scaleWeaponParts, } from '../geometryHelpers.js';
/**
 * Lanza cohetes portátil de un solo disparo.
 * Decisión de diseño: el cohete cargado es una pieza separada para que el despiece
 * lo extraiga del tubo y se vean la ojiva HEAT, la banda de cobre y las aletas plegadas.
 * El `muzzle` apunta a la boca del tubo: es el origen del fogonazo y de la llamarada.
 */
export function buildRocketLauncherModel(materials) {
    const tubo = createPartGroup('tubo', 'Tubo lanzador de fibra', [0, 0, 0]);
    const venturi = createPartGroup('venturi', 'Tobera venturi trasera', [-1.35, 0.05, 0]);
    const cohete = createPartGroup('cohete', 'Cohete HEAT cargado', [1.6, 0.5, 0]);
    const optica = createPartGroup('optica', 'Mira óptica y alza', [0, 1.0, 0.2]);
    const empuñaduras = createPartGroup('empunaduras', 'Empuñaduras y disparador', [-0.1, -0.95, 0]);
    const arnes = createPartGroup('arnes', 'Correa y almohadilla', [0, -0.35, -1.0]);
    const R = 0.17;
    const xStart = -1.85;
    const xEnd = 2.35;
    const L = xEnd - xStart;
    const xMid = (xStart + xEnd) * 0.5;
    // Tubo con pared visible y ánima oscura
    const shell = new THREE.CylinderGeometry(R, R, L, 32, 1, true);
    shell.rotateZ(Math.PI / 2);
    placeMesh(tubo.group, shell, materials.olivePaint, [xMid, 0, 0]);
    const bore = new THREE.CylinderGeometry(R * 0.93, R * 0.93, L * 0.995, 28, 1, true);
    bore.rotateZ(Math.PI / 2);
    placeMesh(tubo.group, bore, materials.darkBore, [xMid, 0, 0]);
    // Anillos de refuerzo y aro de boca reforzado
    for (const x of [-1.2, -0.2, 0.9, 1.8]) {
        const ring = new THREE.CylinderGeometry(R * 1.06, R * 1.06, 0.07, 30, 1, true);
        ring.rotateZ(Math.PI / 2);
        placeMesh(tubo.group, ring, materials.gunmetal, [x, 0, 0]);
    }
    placeMesh(tubo.group, createLatheAlongX([[xEnd - 0.12, R], [xEnd - 0.06, R * 1.14], [xEnd, R * 1.14], [xEnd, R * 0.95]], 30), materials.gunmetal);
    // Estarcido de advertencia corriendo a lo largo del tubo (banda larga y estrecha)
    placeMesh(tubo.group, createCurvedDecal(R * 1.012, 0.9, Math.PI * 0.38, 20), materials.decalRocket, [-0.62, 0.02, 0], [0, 0, Math.PI / 2]);
    // Tobera venturi trasera torneada + rejilla de escape
    placeMesh(venturi.group, createLatheAlongX([
        [xStart, R * 0.98],
        [xStart - 0.06, R * 1.1],
        [xStart - 0.22, R * 0.72],
        [xStart - 0.4, R * 1.24],
        [xStart - 0.46, R * 1.3],
        [xStart - 0.46, R * 1.16],
        [xStart - 0.24, R * 0.6],
        [xStart - 0.08, R * 0.92],
    ], 30), materials.polymerDark);
    const grille = new THREE.CylinderGeometry(R * 1.2, R * 1.2, 0.02, 26, 1, true);
    grille.rotateZ(Math.PI / 2);
    placeMesh(venturi.group, grille, materials.matteSteel, [xStart - 0.44, 0, 0]);
    // --- Cohete HEAT: ojiva, cuerpo motor, banda de cobre y aletas plegadas ---
    const rocket = new THREE.Group();
    placeMesh(rocket, createLatheAlongX([
        [0, 0.001],
        [0.02, 0.05],
        [0.12, 0.115],
        [0.3, 0.145],
        [0.52, 0.148],
        [0.62, 0.132],
        [1.02, 0.128],
        [1.12, 0.142],
        [1.5, 0.142],
        [1.58, 0.11],
        [1.62, 0.001],
    ], 28), materials.tanPaint);
    // Banda de obturación de cobre y anillo de fragmentación preformada
    const band = new THREE.CylinderGeometry(0.151, 0.151, 0.09, 26, 1, true);
    band.rotateZ(Math.PI / 2);
    placeMesh(rocket, band, materials.copperJacket, [0.42, 0, 0]);
    // Anillo rojo de identificación de la ojiva (sustituye a una etiqueta que quedaría
    // mal orientada sobre una superficie tan estrecha)
    const warnBand = new THREE.CylinderGeometry(0.152, 0.152, 0.06, 24, 1, true);
    warnBand.rotateZ(Math.PI / 2);
    placeMesh(rocket, warnBand, materials.markingRed, [0.86, 0, 0]);
    // Aletas estabilizadoras plegadas contra el motor
    const finGeom = createRoundedBox(0.34, 0.11, 0.016, 0.02, 0.006);
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        placeMesh(rocket, finGeom, materials.matteSteel, [1.32, Math.sin(a) * 0.16, Math.cos(a) * 0.16], [a, 0, 0]);
    }
    // Tobera del motor con brasa residual
    placeMesh(rocket, createLatheAlongX([[1.58, 0.09], [1.68, 0.05], [1.72, 0.075], [1.72, 0.001]], 20), materials.gunmetal);
    placeMesh(rocket, new THREE.CylinderGeometry(0.05, 0.05, 0.02, 16), materials.emberGlow, [1.7, 0, 0], [0, 0, Math.PI / 2]);
    rocket.position.set(0.7, 0, 0);
    cohete.group.add(rocket);
    // --- Óptica: soporte, tubo de mira, lentes y alza plegable ---
    placeMesh(optica.group, createRoundedBox(0.34, 0.2, 0.22, 0.025, 0.012), materials.polymerDark, [-0.3, R + 0.11, 0]);
    const rail = buildPicatinnyRail({ length: 0.6, width: 0.19, height: 0.07, pitch: 0.1, material: materials.anodizedAlloy });
    rail.position.set(-0.3, R + 0.2, 0);
    optica.group.add(rail);
    placeMesh(optica.group, createLatheAlongX([
        [-0.66, 0.085],
        [-0.62, 0.1],
        [-0.5, 0.088],
        [-0.1, 0.088],
        [-0.02, 0.108],
        [0.06, 0.108],
        [0.06, 0.082],
        [-0.62, 0.082],
    ], 24), materials.anodizedAlloy, [0, R + 0.36, 0]);
    const lens = new THREE.CylinderGeometry(0.078, 0.078, 0.02, 20);
    lens.rotateZ(Math.PI / 2);
    placeMesh(optica.group, lens, materials.opticGlass, [0.04, R + 0.36, 0]);
    placeMesh(optica.group, lens, materials.opticGlass, [-0.63, R + 0.36, 0]);
    placeMesh(optica.group, new THREE.CylinderGeometry(0.05, 0.055, 0.06, 16), materials.gunmetal, [-0.3, R + 0.46, 0]);
    // Alza plegable de emergencia
    placeMesh(optica.group, createRoundedBox(0.1, 0.16, 0.03, 0.01, 0.005), materials.matteSteel, [1.5, R + 0.1, 0.07]);
    placeMesh(optica.group, createRoundedBox(0.1, 0.16, 0.03, 0.01, 0.005), materials.matteSteel, [1.5, R + 0.1, -0.07]);
    // --- Empuñaduras: pistol grip, guardamonte, gatillo y empuñadura delantera ---
    const grip = createRoundedBox(0.2, 0.46, 0.19, 0.055, 0.024);
    placeMesh(empuñaduras.group, grip, materials.polymerGrip, [-0.52, -R - 0.22, 0], [0, 0, 0.16]);
    placeMesh(empuñaduras.group, createRoundedBox(0.4, 0.14, 0.2, 0.03, 0.014), materials.polymerDark, [-0.44, -R - 0.02, 0]);
    const guard = createCurvedTube([
        [-0.68, -R - 0.16, 0],
        [-0.42, -R - 0.2, 0],
        [-0.3, -R - 0.14, 0],
        [-0.3, -R - 0.02, 0],
    ], 0.028, 18, 6);
    guard.scale(1, 1, 1.5);
    placeMesh(empuñaduras.group, guard, materials.polymerDark);
    placeMesh(empuñaduras.group, createRoundedBox(0.05, 0.14, 0.06, 0.012, 0.006), materials.chromeSteel, [-0.46, -R - 0.14, 0], [0, 0, 0.2]);
    // Botón de armado con testigo
    placeMesh(empuñaduras.group, new THREE.CylinderGeometry(0.035, 0.035, 0.04, 14), materials.polymerAccent, [-0.28, -R - 0.02, 0.11], [Math.PI / 2, 0, 0]);
    placeMesh(empuñaduras.group, new THREE.SphereGeometry(0.016, 10, 8), materials.ledRed, [-0.28, -R + 0.06, 0.13]);
    // Empuñadura delantera plegable
    placeMesh(empuñaduras.group, createRoundedBox(0.17, 0.38, 0.17, 0.05, 0.02), materials.polymerGrip, [0.62, -R - 0.19, 0], [0, 0, -0.12]);
    placeMesh(empuñaduras.group, createRoundedBox(0.26, 0.12, 0.19, 0.028, 0.012), materials.polymerDark, [0.66, -R - 0.01, 0]);
    // Cable del disparador eléctrico recorriendo el tubo
    placeMesh(empuñaduras.group, createCurvedTube([
        [-0.28, -R + 0.02, 0.12],
        [0.4, -R * 0.4, 0.17],
        [1.2, R * 0.2, 0.16],
        [1.9, R * 0.5, 0.1],
    ], 0.016, 24, 6), materials.wireBlack);
    // --- Correa de transporte y almohadilla de hombro ---
    const sling = createCurvedTube([
        [-1.45, -R * 0.6, -0.05],
        [-0.9, -R * 2.6, -0.22],
        [0.4, -R * 2.9, -0.24],
        [1.6, -R * 0.7, -0.06],
    ], 0.05, 30, 6);
    sling.scale(1, 1, 0.35);
    placeMesh(arnes.group, sling, materials.strapWebbing);
    placeMesh(arnes.group, createRoundedBox(0.62, 0.16, 0.26, 0.06, 0.026), materials.rubber, [-1.3, -R - 0.06, 0]);
    for (const x of [-1.45, 1.6]) {
        const loop = new THREE.TorusGeometry(0.05, 0.012, 8, 16);
        loop.rotateY(Math.PI / 2);
        placeMesh(arnes.group, loop, materials.matteSteel, [x, -R * 0.6, 0]);
    }
    placeMesh(arnes.group, createCylinderZ(0.02, 0.3, 10), materials.matteSteel, [0.9, R * 0.6, 0]);
    // El modelo está autoritariamente a media escala: se reescala a los 104 cm reales
    // del lanzador (1 unidad de escena = 10 cm) antes de centrarlo y medirlo.
    const S = 2.2;
    const parts = [tubo, venturi, cohete, optica, empuñaduras, arnes];
    scaleWeaponParts(parts, S);
    return finalizeWeaponModel(parts, 13.5, [xEnd * S, 0, 0]);
}
