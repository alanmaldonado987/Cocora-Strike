// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.
import * as THREE from 'three';
import { braidedRopeSurface, brushedMetalSurface, canvasClothSurface, ductTapeSurface, makeLabelTexture, makePhoneScreenTexture, makeStencilTexture, makeTimerDisplayTexture, paintedMetalSurface, paperSurface, rustedMetalSurface, stippledPolymerSurface, woodSurface, } from './textures.js';
function tag(mat, name) {
    mat.name = name;
    return mat;
}
/** Aplica color + normal + roughness procedurales a un material estándar. */
function applySurface(mat, surface, normalScale = 1) {
    mat.map = surface.map;
    mat.normalMap = surface.normalMap;
    mat.roughnessMap = surface.roughnessMap;
    mat.normalScale = new THREE.Vector2(normalScale, normalScale);
    return mat;
}
export function createWeaponMaterialLibrary() {
    const deps = { surfaces: [], textures: [] };
    const keep = (s) => {
        deps.surfaces.push(s);
        return s;
    };
    const keepTex = (t) => {
        deps.textures.push(t);
        return t;
    };
    // --- Superficies procedurales (compartidas entre varios materiales) -----------
    const steelSurf = keep(brushedMetalSurface([0.42, 0.45, 0.5]));
    const rustSurf = keep(rustedMetalSurface());
    const oliveSurf = keep(paintedMetalSurface([0.29, 0.32, 0.19]));
    const tanSurf = keep(paintedMetalSurface([0.5, 0.44, 0.31]));
    const yellowSurf = keep(paintedMetalSurface([0.78, 0.66, 0.14]));
    const blueSurf = keep(paintedMetalSurface([0.16, 0.34, 0.55]));
    const redSurf = keep(paintedMetalSurface([0.6, 0.16, 0.13]));
    const tapeSurf = keep(ductTapeSurface());
    const clothSurf = keep(canvasClothSurface([0.35, 0.33, 0.25]));
    const ragSurf = keep(canvasClothSurface([0.72, 0.68, 0.6]));
    const ropeSurf = keep(braidedRopeSurface());
    const walnutSurf = keep(woodSurface('nogal'));
    const laminateSurf = keep(woodSurface('laminada'));
    const stippleSurf = keep(stippledPolymerSurface([0.13, 0.14, 0.16]));
    const plasticSurf = keep(stippledPolymerSurface([0.16, 0.17, 0.2]));
    const paperSurf = keep(paperSurface());
    // --- Aceros y metales ---------------------------------------------------------
    const gunmetal = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#343942', metalness: 0.86, roughness: 0.34 }), steelSurf, 0.55), 'Acero al carbono pavonado');
    const bluedSteel = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#232934', metalness: 0.92, roughness: 0.25 }), steelSurf, 0.4), 'Acero pavonado azul profundo');
    const anodizedAlloy = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#2a2e36', metalness: 0.78, roughness: 0.44 }), steelSurf, 0.35), 'Aluminio anodizado negro');
    const matteSteel = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#444a54', metalness: 0.84, roughness: 0.48 }), steelSurf, 0.7), 'Acero mate fosfatado');
    const chromeSteel = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#cfd6df', metalness: 0.96, roughness: 0.16 }), steelSurf, 0.22), 'Acero inoxidable pulido');
    /** Metal oxidado protagonista de las armas caseras. */
    const rustedSteel = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#8a6a4d', metalness: 0.62, roughness: 0.82 }), rustSurf, 1.35), 'Acero oxidado con picaduras');
    const castIron = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#3d3a37', metalness: 0.55, roughness: 0.88 }), rustSurf, 1.1), 'Hierro fundido rugoso');
    const galvanizedPipe = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#7d838c', metalness: 0.8, roughness: 0.56 }), rustSurf, 0.8), 'Tubería galvanizada');
    const darkBore = tag(new THREE.MeshStandardMaterial({ color: '#08090c', metalness: 0.15, roughness: 0.95 }), 'Ánima / cavidad oscura');
    const brass = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#d2aa52', metalness: 0.94, roughness: 0.24 }), steelSurf, 0.25), 'Latón');
    const copperJacket = tag(new THREE.MeshStandardMaterial({ color: '#b86f44', metalness: 0.9, roughness: 0.3 }), 'Cobre (camisa de proyectil)');
    const copperWire = tag(new THREE.MeshStandardMaterial({ color: '#c07a3e', metalness: 0.88, roughness: 0.36 }), 'Hilo de cobre desnudo');
    const wireRed = tag(new THREE.MeshStandardMaterial({ color: '#a8231f', metalness: 0.05, roughness: 0.55 }), 'Cable aislado rojo');
    const wireBlack = tag(new THREE.MeshStandardMaterial({ color: '#14161a', metalness: 0.05, roughness: 0.6 }), 'Cable aislado negro');
    // --- Pinturas militares -------------------------------------------------------
    const olivePaint = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#5c6440', metalness: 0.32, roughness: 0.7 }), oliveSurf, 1.0), 'Pintura militar verde oliva desgastada');
    const tanPaint = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#9c8b64', metalness: 0.3, roughness: 0.68 }), tanSurf, 1.0), 'Pintura arena / coyote');
    const hazardYellow = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#c9a521', metalness: 0.28, roughness: 0.62 }), yellowSurf, 0.9), 'Pintura amarilla de señalización');
    const smokeBlue = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#2f5d8c', metalness: 0.3, roughness: 0.66 }), blueSurf, 0.9), 'Pintura azul identificativa de humo');
    const markingRed = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#9e2b22', metalness: 0.28, roughness: 0.6 }), redSurf, 0.9), 'Pintura roja de marcaje');
    const shellRed = tag(new THREE.MeshStandardMaterial({ color: '#a42026', metalness: 0.05, roughness: 0.38 }), 'Vaina de plástico roja');
    // --- Polímeros, gomas y plásticos --------------------------------------------
    const polymerDark = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#25282f', metalness: 0.06, roughness: 0.78 }), plasticSurf, 0.45), 'Polímero técnico negro');
    const polymerGrip = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#1f2228', metalness: 0.05, roughness: 0.86 }), stippleSurf, 1.3), 'Polímero moleteado (stippling)');
    const polymerAccent = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#3c4149', metalness: 0.1, roughness: 0.7 }), plasticSurf, 0.4), 'Polímero gris de refuerzo');
    const rubber = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#181a1e', metalness: 0.02, roughness: 0.95 }), stippleSurf, 0.8), 'Goma vulcanizada');
    const plasticWhite = tag(new THREE.MeshStandardMaterial({ color: '#c8c9c2', metalness: 0.04, roughness: 0.52 }), 'Plástico ABS claro');
    /** Bloques de explosivo plástico tipo masilla con envoltorio. */
    const plasticExplosive = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#c9b98d', metalness: 0.02, roughness: 0.72 }), paperSurf, 0.6), 'Explosivo plástico (masilla beige)');
    const powderDark = tag(new THREE.MeshStandardMaterial({ color: '#191713', metalness: 0.08, roughness: 0.96 }), 'Pólvora negra granulada');
    // --- Vidrios y líquidos -------------------------------------------------------
    const glassClear = tag(new THREE.MeshPhysicalMaterial({
        color: '#cfe4e6',
        metalness: 0,
        roughness: 0.06,
        transparent: true,
        opacity: 0.4,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        ior: 1.52,
        reflectivity: 0.9,
        envMapIntensity: 2.1,
        side: THREE.DoubleSide,
    }), 'Vidrio transparente');
    const glassAmber = tag(new THREE.MeshPhysicalMaterial({
        color: '#4f7a34',
        metalness: 0,
        roughness: 0.08,
        transparent: true,
        opacity: 0.52,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        ior: 1.5,
        reflectivity: 0.85,
        envMapIntensity: 2.0,
        side: THREE.DoubleSide,
    }), 'Vidrio verde de botella');
    const liquidFuel = tag(new THREE.MeshPhysicalMaterial({
        color: '#c9922f',
        metalness: 0,
        roughness: 0.12,
        transparent: true,
        opacity: 0.78,
        clearcoat: 0.7,
        ior: 1.42,
        envMapIntensity: 1.2,
    }), 'Gasolina / combustible ámbar');
    const opticGlass = tag(new THREE.MeshPhysicalMaterial({
        color: '#144a56',
        metalness: 0.18,
        roughness: 0.06,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        transparent: true,
        opacity: 0.86,
        envMapIntensity: 2.4,
    }), 'Lente óptica multicapa');
    // --- Textiles, cinta y cuerda -------------------------------------------------
    const ductTape = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#9aa0a6', metalness: 0.08, roughness: 0.66 }), tapeSurf, 1.2), 'Cinta adhesiva americana');
    const electricalTape = tag(new THREE.MeshStandardMaterial({ color: '#15171b', metalness: 0.05, roughness: 0.48 }), 'Cinta aislante negra');
    const canvasCloth = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#6b6650', metalness: 0.02, roughness: 0.9 }), clothSurf, 1.4), 'Lona de algodón encerada');
    const strapWebbing = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#4b4838', metalness: 0.02, roughness: 0.88 }), clothSurf, 1.2), 'Cincha de nylon');
    const ragCloth = tag(applySurface(new THREE.MeshStandardMaterial({
        color: '#b9b0a0',
        metalness: 0.02,
        roughness: 0.92,
        side: THREE.DoubleSide,
    }), ragSurf, 1.5), 'Trapo de algodón (mecha)');
    const fuseRope = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#a8916a', metalness: 0.03, roughness: 0.9 }), ropeSurf, 1.8), 'Cuerda / mecha trenzada');
    // --- Maderas ------------------------------------------------------------------
    const woodWalnut = tag(applySurface(new THREE.MeshPhysicalMaterial({
        metalness: 0.04,
        roughness: 0.46,
        clearcoat: 0.35,
        clearcoatRoughness: 0.32,
    }), walnutSurf, 0.9), 'Madera de nogal barnizada');
    const woodLaminate = tag(applySurface(new THREE.MeshPhysicalMaterial({
        metalness: 0.04,
        roughness: 0.38,
        clearcoat: 0.48,
        clearcoatRoughness: 0.24,
    }), laminateSurf, 0.9), 'Madera laminada barnizada');
    const bakelite = tag(applySurface(new THREE.MeshStandardMaterial({ color: '#6f3220', metalness: 0.06, roughness: 0.46 }), stippleSurf, 0.8), 'Baquelita');
    // --- Emisivos -----------------------------------------------------------------
    const sightGreen = tag(new THREE.MeshStandardMaterial({
        color: '#6cffaa',
        emissive: '#27db74',
        emissiveIntensity: 1.5,
        roughness: 0.25,
        metalness: 0.1,
    }), 'Punto luminoso verde (tritio)');
    const sightRed = tag(new THREE.MeshStandardMaterial({
        color: '#ff453a',
        emissive: '#ff2d20',
        emissiveIntensity: 1.9,
        roughness: 0.2,
        metalness: 0.1,
    }), 'Punto luminoso rojo');
    /** Brasa viva de la mecha encendida: alimenta también el bloom del post-proceso. */
    const emberGlow = tag(new THREE.MeshStandardMaterial({
        color: '#ffb14d',
        emissive: '#ff7a18',
        emissiveIntensity: 4.2,
        roughness: 0.6,
        metalness: 0,
    }), 'Brasa incandescente');
    const ledRed = tag(new THREE.MeshStandardMaterial({
        color: '#ff2f22',
        emissive: '#ff1a0a',
        emissiveIntensity: 3.4,
        roughness: 0.3,
    }), 'LED rojo de armado');
    // --- Calcomanías, etiquetas y pantallas --------------------------------------
    const decalMat = (tex, name, doubleSided = false) => tag(new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        roughness: 0.74,
        metalness: 0.05,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    }), name);
    const decalFrag = decalMat(keepTex(makeStencilTexture('M67 · FRAG', '#e8c53a', 'COMP B 180 g')), 'Estarcido amarillo M67 FRAG');
    const decalFlash = decalMat(keepTex(makeLabelTexture({
        title: 'FLASH-BANG',
        lines: ['ATURDIDORA · 180 dB', 'LOT 04-2291'],
        background: '#1c1d20',
        foreground: '#f2e9c8',
        accent: '#d8b02c',
        stripes: true,
    })), 'Etiqueta negra FLASH-BANG');
    const decalSmoke = decalMat(keepTex(makeLabelTexture({
        title: 'M18 SMOKE',
        lines: ['AZUL · 60 s', 'NO LANZAR EN RECINTO'],
        background: '#cfd6dd',
        foreground: '#16324d',
        accent: '#2f5d8c',
    })), 'Etiqueta azul M18 SMOKE');
    // El estarcido del tubo se lee a lo largo del eje X: se gira la textura 90° en UV
    // para que las letras corran paralelas al tubo y no alrededor de su circunferencia.
    const rocketStencil = keepTex(makeStencilTexture('HEAT 66 mm', '#d8d2bc', 'PELIGRO · RETROCESO 15 m'));
    rocketStencil.wrapS = THREE.RepeatWrapping;
    rocketStencil.wrapT = THREE.RepeatWrapping;
    rocketStencil.center.set(0.5, 0.5);
    rocketStencil.rotation = Math.PI / 2;
    const decalRocket = decalMat(rocketStencil, 'Estarcido de tubo lanzacohetes');
    const decalHazard = decalMat(keepTex(makeLabelTexture({
        title: 'PELIGRO',
        lines: ['CARGA IMPROVISADA', 'NO MANIPULAR'],
        background: '#c8a92a',
        foreground: '#191713',
        accent: '#191713',
        stripes: true,
    })), 'Etiqueta de peligro rayada');
    const decalC4 = decalMat(keepTex(makeStencilTexture('C-4 · 1.25 LB', '#2c2a20', 'M112 DEMOLITION')), 'Estarcido de bloque C-4');
    const decalMolotov = decalMat(keepTex(makeLabelTexture({
        title: 'GASOLINA 95',
        lines: ['1 L · INFLAMABLE', 'ENVASE RETORNABLE'],
        background: '#ddd3b6',
        foreground: '#7a2018',
        accent: '#7a2018',
    })), 'Etiqueta de papel de botella');
    const timerScreen = tag(new THREE.MeshStandardMaterial({
        map: keepTex(makeTimerDisplayTexture('00:07')),
        emissiveMap: keepTex(makeTimerDisplayTexture('00:07')),
        emissive: '#8ef06a',
        emissiveIntensity: 1.6,
        roughness: 0.32,
        metalness: 0.1,
    }), 'Pantalla LCD de temporizador');
    const phoneScreen = tag(new THREE.MeshStandardMaterial({
        map: keepTex(makePhoneScreenTexture()),
        emissiveMap: keepTex(makePhoneScreenTexture()),
        emissive: '#5aa9e6',
        emissiveIntensity: 1.2,
        roughness: 0.22,
        metalness: 0.1,
    }), 'Pantalla de teléfono detonador');
    const pbrMaterials = [
        gunmetal,
        bluedSteel,
        anodizedAlloy,
        matteSteel,
        chromeSteel,
        rustedSteel,
        castIron,
        galvanizedPipe,
        darkBore,
        brass,
        copperJacket,
        copperWire,
        wireRed,
        wireBlack,
        olivePaint,
        tanPaint,
        hazardYellow,
        smokeBlue,
        markingRed,
        shellRed,
        polymerDark,
        polymerGrip,
        polymerAccent,
        rubber,
        plasticWhite,
        plasticExplosive,
        powderDark,
        glassClear,
        glassAmber,
        liquidFuel,
        opticGlass,
        ductTape,
        electricalTape,
        canvasCloth,
        strapWebbing,
        ragCloth,
        fuseRope,
        woodWalnut,
        woodLaminate,
        bakelite,
        sightGreen,
        sightRed,
        emberGlow,
        ledRed,
        decalFrag,
        decalFlash,
        decalSmoke,
        decalRocket,
        decalHazard,
        decalC4,
        decalMolotov,
        timerScreen,
        phoneScreen,
    ];
    // Caché de variantes resaltadas para el modo inspección de piezas
    const highlightCache = new Map();
    const getHighlightMaterial = (base) => {
        const cached = highlightCache.get(base);
        if (cached)
            return cached;
        const cloned = base.clone();
        cloned.name = `${base.name} (resaltado)`;
        // Se hereda el estado prístino guardado en userData para que el modo fantasma
        // pueda restaurar la opacidad original aunque el clon se cree ya atenuado.
        cloned.userData = { ...base.userData };
        if (cloned instanceof THREE.MeshStandardMaterial ||
            cloned instanceof THREE.MeshPhysicalMaterial) {
            cloned.emissive = new THREE.Color('#f0a83c');
            cloned.emissiveIntensity = Math.max(cloned.emissiveIntensity ?? 0, 0.55);
        }
        highlightCache.set(base, cloned);
        return cloned;
    };
    return {
        gunmetal,
        bluedSteel,
        anodizedAlloy,
        matteSteel,
        chromeSteel,
        rustedSteel,
        castIron,
        galvanizedPipe,
        darkBore,
        brass,
        copperJacket,
        copperWire,
        wireRed,
        wireBlack,
        olivePaint,
        tanPaint,
        hazardYellow,
        smokeBlue,
        markingRed,
        shellRed,
        polymerDark,
        polymerGrip,
        polymerAccent,
        rubber,
        plasticWhite,
        plasticExplosive,
        powderDark,
        glassClear,
        glassAmber,
        liquidFuel,
        opticGlass,
        ductTape,
        electricalTape,
        canvasCloth,
        strapWebbing,
        ragCloth,
        fuseRope,
        woodWalnut,
        woodLaminate,
        bakelite,
        sightGreen,
        sightRed,
        emberGlow,
        ledRed,
        decalFrag,
        decalFlash,
        decalSmoke,
        decalRocket,
        decalHazard,
        decalC4,
        decalMolotov,
        timerScreen,
        phoneScreen,
        getHighlightMaterial,
        listMaterials: () => pbrMaterials,
        dispose: () => {
            deps.surfaces.forEach((s) => s.dispose());
            deps.textures.forEach((t) => t.dispose());
            pbrMaterials.forEach((m) => m.dispose());
            highlightCache.forEach((m) => m.dispose());
            highlightCache.clear();
        },
    };
}
