// test/fpMelee.test.js
// Armas blancas con pack animado (client/js/player/fpMelee.js + fpPackState.packAttack): cada arma blanca de FP_MELEE
// usa un pack de packs.json con sus golpes, el golpe cae en pantalla cuando el juego lo cuenta (MELEE_IMPACT_S del clic),
// los golpes se alternan y el modelo del arma se cuelga del hueso del arma del pack con la guarda, la punta y el filo de
// la hoja medida.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { FP_MELEE, meleeFor, nextAttack, attackSpeed, attackTiming, meleeAttachMatrix, MELEE_IMPACT_S, MELEE_MAX_SPEED, MELEE_FOLLOW_S, MELEE_RECOVER_MAX_SPEED } from '../client/js/player/fpMelee.js';
import { createPackState, packEquip, packAttack, packStep, PACK_FADE, PACK_DRAW_MAX_S } from '../client/js/player/fpPackState.js';
import { WEAPONS } from '../shared/config.js';
import { WEAPON_VARIANTS, DEFAULT_WEAPON_SKINS } from '../shared/weaponVariants.js';

const FP_DIR = new URL('../client/assets/models/fp/', import.meta.url);
const packs = JSON.parse(fs.readFileSync(new URL('packs.json', FP_DIR), 'utf8'));
/** Marco del machete cafetero (weaponVariants.createCafeteroMachete): mango en +Z, guarda en 0.095, punta en ~0.57. */
const MACHETE_TIP_Z = 0.57;
/** Muñeca derecha de cada pack de arma blanca (PACK_VIEW[pack].grip de fpPackRig.js, que no se carga en Node). */
const WRIST = { fists: 'R_wrist_027', fists_combate: 'R_wrist_025' };

async function loadPack(file) {
  const buf = fs.readFileSync(new URL(file, FP_DIR));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'node_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  return loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}

function run(s, clips, sec) {
  for (let i = 0, n = Math.round(sec * 60); i < n; i++) packStep(s, clips, 1 / 60);
  return s;
}

test('cada arma blanca de la ranura fists (machete y los dos cuchillos) tiene pack con brazos y golpes', () => {
  const ids = WEAPON_VARIANTS.fists.map((v) => v.id);
  assert.deepEqual(ids, ['cafetero', 'glb:knife_tactical', 'glb:knife_combat']);
  assert.equal(DEFAULT_WEAPON_SKINS.fists, 'cafetero', 'el machete sigue siendo el de salida');
  for (const v of WEAPON_VARIANTS.fists) {
    assert.ok(meleeFor(v.id), `${v.id}: sin entrada en FP_MELEE`);
    // Los cuchillos: su modelo suelto (tercera persona, botín, armería) exportado del pack
    if (v.source === 'glb') assert.ok(fs.existsSync(new URL(`../client/assets/models/weapons/${v.ref}.glb`, import.meta.url)), `${v.id}: falta weapons/${v.ref}.glb`);
  }
  assert.equal(packs.slots['fists'].melee.model.file, 'weapons/knife_tactical.glb');
  assert.equal(packs.slots['fists_combate'].melee.model.file, 'weapons/knife_combat.glb');
  const e = meleeFor('cafetero');
  assert.ok(e, 'sin entrada en FP_MELEE');
  assert.equal(meleeFor('no-existe'), null);
  assert.equal(meleeFor(undefined), null);
  for (const [id, entry] of Object.entries(FP_MELEE)) {
    const pack = packs.slots?.[entry.pack];
    assert.ok(pack, `${id}: el pack ${entry.pack} no está en packs.json`);
    assert.ok(pack.melee?.blade, `${id}: el pack ${entry.pack} no es de arma blanca (sin melee.blade)`);
    for (const name of ['idle', 'draw']) assert.ok(pack.clips[name] > 0, `${id}: falta el clip ${name}`);
    assert.ok(entry.attacks.length >= 1);
    for (const a of entry.attacks) {
      assert.ok(pack.clips[a] > 0, `${id}: el pack no trae el golpe ${a}`);
      assert.ok(pack.melee.impacts[a] > 0 && pack.melee.impacts[a] < pack.clips[a], `${id}/${a}: impacto ${pack.melee.impacts[a]}`);
    }
  }
});

test('el golpe cae en pantalla cuando el juego lo cuenta (y antes del siguiente golpe)', () => {
  const fire = WEAPONS.fists.fireRateMs / 1000;
  for (const [id, entry] of Object.entries(FP_MELEE)) {
    const pack = packs.slots[entry.pack];
    for (const a of entry.attacks) {
      const impact = pack.melee.impacts[a];
      const speed = attackSpeed(impact);
      assert.ok(speed >= 1 && speed <= MELEE_MAX_SPEED, `${id}/${a}: velocidad ${speed}`);
      const at = impact / speed;
      // El golpe por código de siempre: 0.07-0.16 s después del clic; el servidor lo cuenta al recibir el disparo
      assert.ok(at >= 0.07 && at <= 0.16, `${id}/${a}: golpea a ${at.toFixed(3)} s del clic`);
      assert.ok(at < fire / 2, `${id}/${a}: el golpe debe verse antes de que se pueda dar el siguiente (${fire} s)`);
    }
  }
  assert.equal(attackSpeed(MELEE_IMPACT_S * 0.5), 1, 'nunca más lento que el animador');
  assert.equal(attackSpeed(undefined), 1);
  assert.equal(attackSpeed(10), MELEE_MAX_SPEED);
});

test('los golpes se alternan: con dos, uno y otro; con más, nunca el mismo dos veces seguidas', () => {
  assert.equal(nextAttack(2, -1, 0.9), 0, 'el primero tras equipar');
  let i = -1;
  const seq = [];
  for (let k = 0; k < 6; k++) seq.push((i = nextAttack(2, i, Math.random())));
  assert.deepEqual(seq, [0, 1, 0, 1, 0, 1]);
  assert.equal(nextAttack(1, 0, 0.5), 0);
  assert.equal(nextAttack(0, -1, 0.5), -1);
  i = 0;
  for (let k = 0; k < 200; k++) {
    const n = nextAttack(4, i, k / 200);
    assert.ok(n !== i && n >= 0 && n < 4, `${i} -> ${n}`);
    i = n;
  }
  const seen = new Set();
  for (let k = 0; k < 30; k++) seen.add(nextAttack(4, 0, k / 30));
  assert.deepEqual([...seen].sort(), [1, 2, 3], 'con 4 golpes, cualquiera de los otros tres');
});

test('packAttack: el golpe arranca desde 0 a su velocidad, corta el sacar y el anterior con fundido y vuelve a quieto', () => {
  const clips = packs.slots.fists.clips;
  const s = createPackState();
  packEquip(s, 'fists', clips);
  assert.equal(s.clip, 'draw');
  assert.ok(clips.draw <= PACK_DRAW_MAX_S, 'el sacar del cuchillo no se acelera');
  run(s, clips, 0.05);
  // Golpe a media subida: el arma blanca golpea ya (el juego deja golpear a los 80 ms de cambiar de arma)
  assert.equal(packAttack(s, clips, 'slash', 1.1), true);
  assert.equal(s.clip, 'slash');
  assert.equal(s.time, 0);
  assert.equal(s.speed, 1.1);
  assert.equal(s.loop, false);
  assert.equal(s.fade, PACK_FADE.melee);
  const serial = s.serial;
  run(s, clips, 0.3);
  assert.equal(s.clip, 'slash');
  assert.ok(Math.abs(s.time - 0.3 * 1.1) < 1e-6);
  // El siguiente golpe a la cadencia del juego corta el final del anterior
  packAttack(s, clips, 'slash2', 1);
  assert.equal(s.clip, 'slash2');
  assert.ok(s.serial > serial);
  run(s, clips, clips.slash2 + 0.05);
  assert.equal(s.clip, 'idle', 'al acabar el golpe, quieto con fundido');
  assert.equal(s.loop, true);
  assert.equal(packAttack(s, clips, 'no_existe', 1), false);
  assert.equal(packAttack(createPackState(), clips, 'slash', 1), false, 'sin equipar no hay golpe');
});

test('el modelo del arma blanca se cuelga del hueso del arma del pack: guarda, punta y filo como la hoja medida', async () => {
  for (const [id, entry] of Object.entries(FP_MELEE)) {
    const pack = packs.slots[entry.pack];
    const blade = pack.melee.blade;
    const gltf = await loadPack(pack.file);
    gltf.scene.updateMatrixWorld(true);
    const node = gltf.scene.getObjectByName(blade.node);
    assert.ok(node, `${id}: falta el nodo ${blade.node}`);
    if (!entry.model) {
      // El cuchillo del propio pack: sus mallas vienen en el GLB colgadas del nodo del arma
      assert.ok(pack.melee.meshes.length > 0, `${id}: el pack no conserva su arma (melee.meshes)`);
      for (const n of pack.melee.meshes) {
        const m = gltf.scene.getObjectByName(n);
        let under = false;
        for (let p = m; p; p = p.parent) if (p === node) under = true;
        assert.ok(m?.isMesh && under, `${id}: falta la malla ${n} bajo ${blade.node}`);
      }
      continue;
    }
    const scale = node.getWorldScale(new THREE.Vector3()).x;
    const attach = new THREE.Matrix4().fromArray(meleeAttachMatrix(entry.model, blade.local, scale));
    const world = node.matrixWorld.clone().multiply(attach);
    const toRig = (v) => new THREE.Vector3(...v).applyMatrix4(world);
    // Guarda del modelo sobre la guarda medida (rig, reposo)
    assert.ok(toRig(entry.model.guard).distanceTo(new THREE.Vector3(...blade.rig.guard)) < 0.002, `${id}: guarda`);
    // A escala 1 en el rig y hacia la punta de la hoja del pack
    const g = new THREE.Vector3(...blade.rig.guard);
    const axis = new THREE.Vector3(...blade.rig.tip).sub(g).normalize();
    const tip = toRig([0, 0, MACHETE_TIP_Z]);
    assert.ok(Math.abs(tip.distanceTo(g) - (MACHETE_TIP_Z - 0.095)) < 0.002, `${id}: escala (${tip.distanceTo(g)})`);
    assert.ok(tip.sub(g).normalize().dot(axis) > 0.999, `${id}: la punta no sigue la hoja del pack`);
    // El filo del modelo (sin su parte a lo largo de la hoja) hacia el filo del cuchillo del pack (local +edge al rig)
    const edgeRig = new THREE.Vector3(...blade.local.edge).transformDirection(node.matrixWorld);
    const f = new THREE.Vector3(...entry.model.forward).normalize();
    const me = new THREE.Vector3(...entry.model.edge);
    me.addScaledVector(f, -me.dot(f)).normalize().multiplyScalar(0.02);
    const e = toRig(f.clone().multiplyScalar(0.3).add(me).toArray()).sub(toRig(f.clone().multiplyScalar(0.3).toArray())).normalize();
    assert.ok(e.dot(edgeRig) > 0.999, `${id}: filo ${e.toArray()} vs ${edgeRig.toArray()}`);
  }
});

test('giro de muñeca (tilt): la mano y el nodo del arma comparten articulación y giro, y levanta la punta en la guardia', async () => {
  for (const [id, entry] of Object.entries(FP_MELEE)) {
    if (!entry.tilt) continue;
    const pack = packs.slots[entry.pack];
    const gltf = await loadPack(pack.file);
    const node = gltf.scene.getObjectByName(pack.melee.blade.node);
    const holder = node.parent;
    // fpPackRig.applyMeleeTilt gira los dos nodos igual en su espacio: deben coincidir (origen y giro) en todos los clips
    const wrist = gltf.scene.getObjectByName(WRIST[entry.pack]);
    assert.ok(wrist && wrist !== holder, `${id}: sin muñeca derecha`);
    const mixer = new THREE.AnimationMixer(gltf.scene);
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
    for (const clip of gltf.animations) {
      const a = mixer.clipAction(clip);
      mixer.stopAllAction();
      a.play();
      for (let t = 0; t <= clip.duration; t += 1 / 15) {
        a.time = t;
        mixer.update(0);
        gltf.scene.updateMatrixWorld(true);
        holder.getWorldQuaternion(qa);
        wrist.getWorldQuaternion(qb);
        assert.ok(qa.angleTo(qb) < 0.01, `${id}/${clip.name}: muñeca y nodo del arma giran distinto en ${t.toFixed(2)} s`);
        assert.ok(holder.getWorldPosition(new THREE.Vector3()).distanceTo(wrist.getWorldPosition(new THREE.Vector3())) < 0.003);
      }
    }
    // En la guardia (idle) el giro levanta la punta del arma
    const tipY = (tilt) => {
      const a = mixer.clipAction(gltf.animations.find((c) => c.name === 'idle'));
      mixer.stopAllAction();
      a.play();
      a.time = 0;
      mixer.update(0);
      const base = holder.quaternion.clone();
      const v = new THREE.Vector3(...pack.melee.blade.local.edge).applyQuaternion(node.quaternion).normalize();
      holder.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(v, tilt));
      gltf.scene.updateMatrixWorld(true);
      const y = new THREE.Vector3(...pack.melee.blade.local.tip).applyMatrix4(node.matrixWorld).y;
      holder.quaternion.copy(base);
      return y;
    };
    assert.ok(tipY(entry.tilt) > tipY(0) + 0.03, `${id}: el giro no levanta la punta`);
  }
});

test('la hoja no pasa por la cámara en la guardia, al sacar ni en los golpes (con el giro de muñeca)', async () => {
  for (const [id, entry] of Object.entries(FP_MELEE)) {
    const pack = packs.slots[entry.pack];
    const blade = pack.melee.blade;
    const gltf = await loadPack(pack.file);
    const node = gltf.scene.getObjectByName(blade.node);
    const holder = node.parent;
    const wrist = gltf.scene.getObjectByName(WRIST[entry.pack]);
    gltf.scene.updateMatrixWorld(true);
    const scale = node.getWorldScale(new THREE.Vector3()).x;
    // Pomo y punta: del modelo colgado (15 cm detrás de la guarda y el largo de hoja del machete delante) o, con el
    // arma del propio pack, los medidos en su nodo
    let attach = new THREE.Matrix4();
    let ends = [new THREE.Vector3(...blade.local.pommel), new THREE.Vector3(...blade.local.tip)];
    if (entry.model) {
      attach = new THREE.Matrix4().fromArray(meleeAttachMatrix(entry.model, blade.local, scale));
      const f = new THREE.Vector3(...entry.model.forward).normalize();
      const g = new THREE.Vector3(...entry.model.guard);
      ends = [g.clone().addScaledVector(f, -0.15), g.clone().addScaledVector(f, MACHETE_TIP_Z - 0.095)];
    }
    const mixer = new THREE.AnimationMixer(gltf.scene);
    const seg = new THREE.Line3();
    const cp = new THREE.Vector3();
    for (const name of ['idle', 'draw', ...entry.attacks]) {
      const a = mixer.clipAction(gltf.animations.find((c) => c.name === name));
      mixer.stopAllAction();
      a.play();
      let min = Infinity;
      for (let t = 0; t <= a.getClip().duration + 1e-6; t += 1 / 60) {
        a.time = t;
        mixer.update(0);
        const bh = holder.quaternion.clone(), bw = wrist.quaternion.clone();
        if (entry.tilt) {
          const v = new THREE.Vector3(...blade.local.edge).applyQuaternion(node.quaternion).normalize();
          const q = new THREE.Quaternion().setFromAxisAngle(v, entry.tilt);
          holder.quaternion.multiply(q);
          wrist.quaternion.multiply(q);
        }
        gltf.scene.updateMatrixWorld(true);
        const m = node.matrixWorld.clone().multiply(attach);
        seg.set(ends[0].clone().applyMatrix4(m), ends[1].clone().applyMatrix4(m));
        seg.closestPointToPoint(new THREE.Vector3(), true, cp);
        min = Math.min(min, cp.length());
        holder.quaternion.copy(bh);
        wrist.quaternion.copy(bw);
      }
      // La cámara del rig (el ojo) está en el origen; el plano cercano del viewmodel a 1 cm
      assert.ok(min > 0.15, `${id}/${name}: la hoja pasa a ${min.toFixed(3)} m del ojo`);
    }
  }
});

test('golpes seguidos a la cadencia del juego: el golpe entero (con su vuelta a la guardia) cabe antes del siguiente clic', () => {
  const fire = WEAPONS.fists.fireRateMs / 1000;
  for (const [id, entry] of Object.entries(FP_MELEE)) {
    const pack = packs.slots[entry.pack];
    for (const a of entry.attacks) {
      const impact = pack.melee.impacts[a];
      const dur = pack.clips[a];
      const t = attackTiming(impact, dur, fire);
      // El tajo en sí, como antes: golpea a MELEE_IMPACT_S y sigue a esa velocidad hasta MELEE_FOLLOW_S después
      assert.equal(t.speed, attackSpeed(impact));
      assert.ok(Math.abs(t.from - Math.min(dur, impact + MELEE_FOLLOW_S)) < 1e-9);
      // Solo la vuelta (desde `from`) se acelera, lo justo para acabar antes del siguiente clic, y nunca más lenta
      assert.ok(t.speed2 >= t.speed && t.speed2 <= MELEE_RECOVER_MAX_SPEED, `${id}/${a}: vuelta x${t.speed2.toFixed(2)}`);
      const ends = t.from / t.speed + (dur - t.from) / t.speed2;
      assert.ok(ends <= fire + 1e-9, `${id}/${a}: acaba a ${ends.toFixed(3)} s (cadencia ${fire} s)`);
      // Con la máquina de estados: al llegar el siguiente clic ya está en quieto (o en el último fotograma)
      const s = createPackState();
      packEquip(s, 'fists', pack.clips);
      run(s, pack.clips, 1);
      packAttack(s, pack.clips, a, t.speed, t.from, t.speed2);
      run(s, pack.clips, fire);
      assert.ok(s.clip === 'idle' || s.time >= dur - 1 / 60, `${id}/${a}: ${s.clip} ${s.time.toFixed(3)} de ${dur}`);
    }
  }
  // Sin cadencia (o con tiempo de sobra), la vuelta va a la misma velocidad que el tajo
  const loose = attackTiming(0.117, 0.633, 5);
  assert.equal(loose.speed2, loose.speed);
});

test('packAttack con vuelta acelerada: hasta `from` a speed y desde ahí a speed2, sin perder tiempo en el cambio', () => {
  const clips = { idle: 1, slash: 0.6 };
  const s = createPackState();
  packEquip(s, 'fists', clips);
  packAttack(s, clips, 'slash', 1, 0.2, 2);
  packStep(s, clips, 0.1);
  assert.ok(Math.abs(s.time - 0.1) < 1e-9);
  packStep(s, clips, 0.15); // 0.1 s hasta `from` a x1 y 0.05 s más a x2
  assert.ok(Math.abs(s.time - 0.3) < 1e-9, `t ${s.time}`);
  packStep(s, clips, 0.1);
  assert.ok(Math.abs(s.time - 0.5) < 1e-9);
  // Un clip nuevo (cualquiera) vuelve a una sola velocidad
  packAttack(s, clips, 'slash', 1.5);
  packStep(s, clips, 0.2);
  assert.ok(Math.abs(s.time - 0.3) < 1e-9);
});
