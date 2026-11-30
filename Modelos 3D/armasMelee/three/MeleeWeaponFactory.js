// Generado por tools/port_weapon_models.mjs a partir del TypeScript de "Modelos 3D". No editar a mano.
import * as THREE from 'three';
import { getBladeGeometry, getBladeProfile } from './bladeProfile.js';
import { bladeMaterials, gripMaterial, plainMaterial } from './textures.js';
const geoCache = new Map();
function cached(key, build) {
    if (!geoCache.has(key))
        geoCache.set(key, build());
    return geoCache.get(key);
}
/**
 * Guarda esculpida (quillón) en el plano de la hoja: alas curvas, sin cajas.
 * `halfWidth` = semilongitud del quillón; `height` = altura de la pieza.
 */
function quillonGeometry(config, halfWidth, height) {
    const key = `quillon:${config.id}:${halfWidth.toFixed(4)}:${height.toFixed(4)}`;
    return cached(key, () => {
        const a = halfWidth;
        const h = height;
        const s = new THREE.Shape();
        s.moveTo(0, -h * 0.45);
        s.quadraticCurveTo(a * 0.62, -h * 0.62, a, -h * 0.02);
        s.quadraticCurveTo(a * 1.04, h * 0.3, a * 0.8, h * 0.46);
        s.quadraticCurveTo(a * 0.42, h * 0.66, 0, h * 0.58);
        s.quadraticCurveTo(-a * 0.42, h * 0.66, -a * 0.8, h * 0.46);
        s.quadraticCurveTo(-a * 1.04, h * 0.3, -a, -h * 0.02);
        s.quadraticCurveTo(-a * 0.62, -h * 0.62, 0, -h * 0.45);
        const depth = Math.max(0.011, config.thickness * 0.85);
        const geo = new THREE.ExtrudeGeometry(s, {
            depth,
            bevelEnabled: true,
            bevelThickness: depth * 0.22,
            bevelSize: 0.0022,
            bevelOffset: 0,
            bevelSegments: 2,
            curveSegments: 16,
        });
        geo.translate(0, 0, -depth / 2);
        return geo;
    });
}
function makePommel(config, guardMat, gripMat) {
    const g = new THREE.Group();
    const L = config.grip.length;
    const r = config.grip.radius;
    const isRing = config.grip.guard === 'ring' || config.grip.shape === 'ring';
    if (isRing) {
        const ringGeo = cached(`ring:${r}`, () => new THREE.TorusGeometry(r * 1.25, r * 0.28, 10, 28));
        const ring = new THREE.Mesh(ringGeo, guardMat);
        ring.position.y = -L - r * 1.35;
        ring.rotation.x = Math.PI / 2;
        ring.castShadow = true;
        ring.name = 'pommel-ring';
        g.add(ring);
        const bridge = new THREE.Mesh(cached('ringBridge', () => new THREE.CylinderGeometry(r * 0.8, r * 0.8, r * 0.9, 10)), gripMat);
        bridge.position.y = -L - r * 0.4;
        g.add(bridge);
    }
    else {
        const capGeo = cached(`pommel:${r}:${config.grip.shape}`, () => new THREE.CylinderGeometry(r * 0.72, r * (config.grip.shape === 'barrel' ? 1.02 : 0.86), r * 0.7, 14));
        const cap = new THREE.Mesh(capGeo, guardMat);
        cap.position.y = -L - r * 0.3;
        cap.castShadow = true;
        cap.name = 'pommel-cap';
        g.add(cap);
        if (config.grip.guard === 'full') {
            const ring = new THREE.Mesh(cached(`pommelRing:${r}`, () => new THREE.TorusGeometry(r * 0.8, r * 0.14, 8, 22)), plainMaterial(config.accents.rivet, 0.9, 0.24));
            ring.position.y = -L + r * 0.1;
            ring.rotation.x = Math.PI / 2;
            g.add(ring);
        }
    }
    return g;
}
function makeGrip(config) {
    const group = new THREE.Group();
    group.name = 'grip';
    const L = config.grip.length;
    const r = config.grip.radius;
    const gMat = gripMaterial(config.grip.key, config.grip.tint, config.grip.wrap);
    const guardMat = plainMaterial(config.accents.guard, 0.86, 0.3);
    const makeCylinderGrip = (top, bottom, height, y, curveSegments = 16) => {
        const key = `cyl:${top}:${bottom}:${height}:${curveSegments}`;
        const geo = cached(key, () => new THREE.CylinderGeometry(top, bottom, height, curveSegments, 2));
        const mesh = new THREE.Mesh(geo, gMat);
        mesh.scale.z = 0.74;
        mesh.position.y = y;
        mesh.castShadow = true;
        return mesh;
    };
    if (config.grip.shape === 'curved') {
        const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0.004, -L * 0.3, 0.006),
            new THREE.Vector3(0.002, -L * 0.68, -0.004),
            new THREE.Vector3(-0.004, -L, 0.004),
        ]);
        const geo = cached(`tube:${r}:${L}`, () => new THREE.TubeGeometry(curve, 18, r, 12, false));
        const mesh = new THREE.Mesh(geo, gMat);
        mesh.scale.z = 0.78;
        mesh.castShadow = true;
        group.add(mesh);
    }
    else if (config.grip.shape === 'barrel') {
        const profile = [];
        for (let i = 0; i <= 10; i++) {
            const t = i / 10;
            profile.push(new THREE.Vector2(r * (0.86 + Math.sin(t * Math.PI) * 0.28), -t * L));
        }
        profile.push(new THREE.Vector2(r * 0.58, -L - 0.005));
        const geo = cached(`lathe:${r}:${L}:barrel`, () => new THREE.LatheGeometry(profile, 18));
        const mesh = new THREE.Mesh(geo, gMat);
        mesh.scale.z = 0.8;
        mesh.castShadow = true;
        group.add(mesh);
    }
    else if (config.grip.shape === 'ergo') {
        const profile = [];
        for (let i = 0; i <= 14; i++) {
            const t = i / 14;
            const wave = 1 + Math.sin(t * Math.PI * 3.2) * 0.055;
            profile.push(new THREE.Vector2(r * wave * (1.06 - t * 0.12), -t * L));
        }
        profile.push(new THREE.Vector2(r * 0.5, -L - 0.004));
        const geo = cached(`lathe:${r}:${L}:ergo`, () => new THREE.LatheGeometry(profile, 18));
        const mesh = new THREE.Mesh(geo, gMat);
        mesh.scale.z = 0.78;
        mesh.castShadow = true;
        group.add(mesh);
        for (let i = 0; i < 3; i++) {
            const bandGeo = cached(`ergoBand:${r}`, () => new THREE.TorusGeometry(r * 1.02, r * 0.09, 6, 20));
            const band = new THREE.Mesh(bandGeo, gMat);
            band.position.y = -L * (0.22 + i * 0.24);
            band.rotation.x = Math.PI / 2;
            band.scale.z = 0.78;
            group.add(band);
        }
    }
    else if (config.grip.shape === 'tapered') {
        group.add(makeCylinderGrip(r * 1.06, r * 0.68, L, -L / 2));
    }
    else {
        group.add(makeCylinderGrip(r, r * 0.94, L, -L / 2));
    }
    // Guardas esculpidas en el plano de la hoja (sin cajas)
    if (config.grip.guard === 'bolster') {
        const h = THREE.MathUtils.clamp(config.width * 0.17, 0.02, 0.04);
        const guard = new THREE.Mesh(quillonGeometry(config, config.width * 0.6, h), guardMat);
        guard.name = 'guard';
        guard.castShadow = true;
        group.add(guard);
    }
    else if (config.grip.guard === 'full') {
        const h = THREE.MathUtils.clamp(config.width * 0.26, 0.03, 0.05);
        const guard = new THREE.Mesh(quillonGeometry(config, config.width * 0.7, h), guardMat);
        guard.name = 'guard';
        guard.castShadow = true;
        group.add(guard);
    }
    else if (config.grip.guard === 'ferrule') {
        const ferrule = new THREE.Mesh(cached(`ferrule:${r}`, () => new THREE.CylinderGeometry(r * 1.12, r * 1.08, 0.022, 20)), guardMat);
        ferrule.scale.z = 0.78;
        ferrule.position.y = -0.004;
        ferrule.castShadow = true;
        group.add(ferrule);
        const ferrule2 = new THREE.Mesh(cached(`ferrule2:${r}`, () => new THREE.CylinderGeometry(r * 1.05, r * 1.08, 0.014, 20)), plainMaterial(config.accents.rivet, 0.92, 0.22));
        ferrule2.scale.z = 0.78;
        ferrule2.position.y = -L * 0.86;
        group.add(ferrule2);
    }
    // Cinta de cuero enrollada
    if (config.grip.wrap) {
        for (let i = 0; i < 6; i++) {
            const band = new THREE.Mesh(cached(`wrapBand:${r}`, () => new THREE.TorusGeometry(r * 1.02, r * 0.11, 6, 18)), plainMaterial('#3a2515', 0.2, 0.8));
            band.scale.z = 0.78;
            band.position.y = -L * (0.14 + i * 0.14);
            band.rotation.x = Math.PI / 2 + 0.2;
            group.add(band);
        }
    }
    // Remaches de bronce / plata
    const rivetMat = plainMaterial(config.accents.rivet, 0.95, 0.24);
    for (let i = 0; i < config.grip.rivets; i++) {
        const t = (i + 1) / (config.grip.rivets + 1);
        for (const side of [-1, 1]) {
            const rivet = new THREE.Mesh(cached(`rivet:${r}`, () => new THREE.CylinderGeometry(r * 0.19, r * 0.19, 0.01, 12)), rivetMat);
            rivet.rotation.x = Math.PI / 2;
            rivet.position.set(0, -L * (0.16 + t * 0.68), side * (r * 0.62 + 0.004));
            group.add(rivet);
        }
    }
    group.add(makePommel(config, guardMat, gMat));
    return group;
}
/**
 * Sierra parcial de lomo: dientes triangulares afilados construidos sobre el
 * propio contorno (geometría propia, sin conos ni cajas).
 */
function makeSaw(config, profile) {
    const group = new THREE.Group();
    group.name = 'saw';
    const C = profile.contour;
    const N = C.length;
    const half = config.thickness / 2 + 0.0004;
    const positions = [];
    const normals = [];
    const uvs = [];
    const index = [];
    const pushVertex = (p, n) => {
        const id = positions.length / 3;
        positions.push(p.x, p.y, p.z);
        normals.push(n.x, n.y, n.z);
        uvs.push(0.5, 0.5);
        return id;
    };
    const addTri = (a, b, c) => {
        const n = new THREE.Vector3()
            .subVectors(b, a)
            .cross(new THREE.Vector3().subVectors(c, a))
            .normalize();
        index.push(pushVertex(a, n), pushVertex(b, n), pushVertex(c, n));
    };
    const addQuad = (a, b, c, d) => {
        const n = new THREE.Vector3()
            .subVectors(b, a)
            .cross(new THREE.Vector3().subVectors(c, a))
            .normalize();
        const i0 = pushVertex(a, n);
        const i1 = pushVertex(b, n);
        const i2 = pushVertex(c, n);
        const i3 = pushVertex(d, n);
        index.push(i0, i1, i2, i1, i3, i2);
    };
    const SPACING = 0.04;
    let prev = -1;
    for (let i = 0; i < N; i++) {
        if (profile.contourS[i] > 0.14)
            continue;
        if (prev >= 0) {
            let d = 0;
            for (let k = prev; k !== i; k = (k + 1) % N)
                d += C[k].distanceTo(C[(k + 1) % N]);
            if (d < SPACING)
                continue;
        }
        prev = i;
        const a = C[(i - 1 + N) % N];
        const b = C[(i + 1) % N];
        const t = new THREE.Vector2().subVectors(b, a).normalize();
        const nrm = profile.inward[i].clone().multiplyScalar(-1);
        const p = C[i];
        const b1 = new THREE.Vector3(p.x - t.x * 0.019, p.y - t.y * 0.019, half);
        const b2 = new THREE.Vector3(p.x + t.x * 0.019, p.y + t.y * 0.019, half);
        const apex = new THREE.Vector3(p.x + nrm.x * 0.016, p.y + nrm.y * 0.016, half);
        const b1b = b1.clone().setZ(-half);
        const b2b = b2.clone().setZ(-half);
        const apexB = apex.clone().setZ(-half);
        addTri(b1, apex, b2);
        addTri(b1b, b2b, apexB);
        addQuad(b1, b2, b2b, b1b);
        addQuad(b2, apex, apexB, b2b);
        addQuad(apex, b1, b1b, apexB);
    }
    if (index.length === 0)
        return group;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mat = plainMaterial(config.steel.tint, 0.92, Math.max(0.32, config.steel.roughness + 0.08));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.name = 'saw-teeth';
    group.add(mesh);
    return group;
}
function makeBlade(config) {
    const group = new THREE.Group();
    group.name = 'blade';
    const profile = getBladeProfile(config);
    const [face, edgeWall, bevel] = bladeMaterials(config);
    const mesh = new THREE.Mesh(getBladeGeometry(config), [face, edgeWall, bevel]);
    mesh.name = 'blade-mesh';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (config.features.includes('saw'))
        group.add(makeSaw(config, profile));
    return { group, tip: profile.tip };
}
function buildGizmos(config, comY, tip) {
    const gizmos = new THREE.Group();
    gizmos.name = 'pivot-gizmos';
    gizmos.visible = false;
    const gripMat = new THREE.MeshBasicMaterial({ color: '#6ee7d0', transparent: true, opacity: 0.95, depthTest: false });
    const comMat = new THREE.MeshBasicMaterial({ color: '#ffbe57', transparent: true, opacity: 0.95, depthTest: false });
    const tipMat = new THREE.MeshBasicMaterial({ color: '#ff6b5e', transparent: true, opacity: 0.95, depthTest: false });
    const gripRing = new THREE.Mesh(new THREE.TorusGeometry(config.grip.radius * 1.55, 0.0035, 6, 30), gripMat);
    gripRing.rotation.x = Math.PI / 2;
    gripRing.renderOrder = 20;
    const gripDot = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), gripMat);
    gripDot.renderOrder = 20;
    const com = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), comMat);
    com.position.y = comY;
    com.renderOrder = 20;
    const comHalo = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0025, 6, 26), comMat);
    comHalo.position.y = comY;
    comHalo.renderOrder = 20;
    const tipCone = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.036, 10), tipMat);
    tipCone.position.copy(tip);
    tipCone.rotation.z = Math.PI;
    tipCone.renderOrder = 20;
    gizmos.add(gripRing, gripDot, com, comHalo, tipCone);
    return gizmos;
}
export class MeleeWeaponFactory {
    rigCache = new Map();
    build(config) {
        const root = new THREE.Group();
        root.name = `weapon:${config.id}`;
        const gripPivot = new THREE.Group();
        gripPivot.name = 'gripPivot';
        const visual = new THREE.Group();
        visual.name = 'visual';
        const { group: bladeGroup, tip } = makeBlade(config);
        const gripGroup = makeGrip(config);
        visual.add(bladeGroup, gripGroup);
        const tipPoint = new THREE.Object3D();
        tipPoint.name = 'tipPoint';
        tipPoint.position.set(tip.x, tip.y, 0);
        visual.add(tipPoint);
        const comOffset = config.bladeLength * (0.14 + config.specs.balance * 0.22);
        const centerOfMassPivot = new THREE.Object3D();
        centerOfMassPivot.name = 'centerOfMassPivot';
        centerOfMassPivot.position.set(0, comOffset, 0);
        const gizmos = buildGizmos(config, comOffset, tipPoint.position);
        gripPivot.add(visual);
        root.add(gripPivot, centerOfMassPivot, gizmos);
        root.userData = {
            weaponId: config.id,
            gripPivot,
            centerOfMassPivot,
            tipPoint,
            visual,
            gizmos,
            comOffset,
        };
        let triangles = 0;
        visual.traverse((o) => {
            if (o instanceof THREE.Mesh) {
                const g = o.geometry;
                const idx = g.index;
                triangles += idx ? idx.count / 3 : (g.attributes.position?.count ?? 0) / 3;
            }
        });
        const rig = {
            root,
            gripPivot,
            centerOfMassPivot,
            tipPoint,
            visual,
            gizmos,
            config,
            comOffset,
            tipLocal: tipPoint.position.clone(),
            triangles: Math.round(triangles),
        };
        this.rigCache.set(config.id, rig);
        return rig;
    }
    /** Rig preconstruido para clonación rápida de proyectiles */
    prototype(config) {
        if (!this.rigCache.has(config.id))
            return this.build(config);
        return this.rigCache.get(config.id);
    }
    /** Clon profundo que comparte geometrías y materiales (sin nuevas subidas a GPU) */
    cloneProjectile(config) {
        const proto = this.prototype(config);
        const group = proto.gripPivot.clone(true);
        group.name = `projectile:${config.id}`;
        return group;
    }
    get totalCached() {
        return this.rigCache.size;
    }
}
export const weaponFactory = new MeleeWeaponFactory();
