// test/throwMotion.test.js
// Lanzamiento de granada moderno en primera persona (client/js/player/throwMotion.js): rasgos de cada explosivo,
// tabla de tiempos (preparar, echar el brazo atrás, latigazo, soltar, seguir y recuperar), el fotograma de soltar que
// sincroniza el envío al servidor con la mano, y una pose continua (sin saltos) con la velocidad máxima al soltar.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  throwTraits, THROW_TIMING, planThrow, holdProgress, sampleThrowMotion, createThrowPose, throwReleaseDelayS, PLACE_TIMING,
  pressTraits
} from '../client/js/player/throwMotion.js';
import { PIN_PULL_S } from '../client/js/player/throwMotion.js';
import { LIGHT_DUR, LIGHT_QUICK_S } from '../client/js/player/fpArmsClips.js';
import { EXPLOSIVES } from '../shared/config.js';

const FRAG = 'v2:granada-fragmentacion';
const FLASH = 'v2:granada-aturdidora';
const SMOKE = 'v2:granada-humo';
const PIPE = 'v2:bomba-tubo';
const MOLOTOV = 'v2:molotov';
const C4 = 'v2:bomba-mochila';
const CLAYMORE = 'glb:landmine';
const tr = (skin) => throwTraits(skin, EXPLOSIVES[skin]);
const T = THROW_TIMING;

const kind = ({ style, prep, spoon }) => ({ style, prep, spoon });

test('rasgos: granadas con anilla y cuchara, molotov y tubo con mechero, C4 por debajo (o apretado) y la Claymore plantada', () => {
  for (const s of [FRAG, FLASH, SMOKE]) assert.deepEqual(kind(tr(s)), { style: 'overhand', prep: 'pin', spoon: true });
  for (const s of [PIPE, MOLOTOV]) assert.deepEqual(kind(tr(s)), { style: 'overhand', prep: 'light', spoon: false });
  assert.deepEqual(tr(C4), { style: 'underhand', prep: 'none', spoon: false, toss: EXPLOSIVES[C4].throwSpeed });
  assert.equal(pressTraits(tr(C4)).style, 'press');
  assert.deepEqual(tr(CLAYMORE), { style: 'plant', prep: 'none', spoon: false, toss: 0 });
  assert.deepEqual(kind(throwTraits('desconocido', undefined)), { style: 'overhand', prep: 'none', spoon: false });
});

test('mantener: primero la preparación (anilla o mechero) y después el brazo atrás', () => {
  const pin = holdProgress(tr(FRAG), 0);
  assert.deepEqual(pin, { prep: 0, cock: 0 });
  assert.equal(holdProgress(tr(FRAG), PIN_PULL_S / 2).prep, 0.5);
  assert.equal(holdProgress(tr(FRAG), PIN_PULL_S).cock, 0);
  assert.ok(Math.abs(holdProgress(tr(FRAG), PIN_PULL_S + T.cockS).cock - 1) < 1e-9);
  assert.equal(holdProgress(tr(MOLOTOV), LIGHT_DUR).prep, 1);
  assert.ok(holdProgress(tr(MOLOTOV), LIGHT_DUR / 2).cock === 0);
  // Colocar: sin preparación ni brazo atrás
  assert.deepEqual(holdProgress(tr(C4), 3), { prep: 1, cock: 1 });
});

test('soltar: con el brazo ya atrás solo queda el latigazo; un clic rápido comprime lo que falta', () => {
  const full = throwReleaseDelayS(tr(FRAG), 2);
  assert.ok(Math.abs(full - (T.windS + T.whipS)) < 1e-9, `${full}`);
  const click = throwReleaseDelayS(tr(FRAG), 0);
  assert.ok(Math.abs(click - (T.quickPinS + T.quickCockS + T.windS + T.whipS)) < 1e-9);
  assert.ok(click <= 0.32, `clic rápido demasiado lento: ${click}`);
  // El molotov comprime el encendido igual que fpArmsClips.stepLightTime (la llama prende antes de soltar)
  const mol = throwReleaseDelayS(tr(MOLOTOV), 0);
  assert.ok(Math.abs(mol - (LIGHT_QUICK_S + T.quickCockS + T.windS + T.whipS)) < 1e-9);
  // Cuanto más se mantiene, antes sale (nunca después)
  let prev = Infinity;
  for (let h = 0; h <= 1.5; h += 0.01) {
    const d = throwReleaseDelayS(tr(FRAG), h);
    assert.ok(d <= prev + 1e-9, `sube en h=${h}`);
    prev = d;
  }
  // Por debajo: bajar el brazo atrás y balancearlo hacia delante
  assert.equal(throwReleaseDelayS(tr(C4), 0), T.underBackS + T.underSwingS);
  // Plantar la Claymore: bajarla, abrir las patas y clavarla
  assert.equal(throwReleaseDelayS(tr(CLAYMORE), 5), PLACE_TIMING.plant.reachS + PLACE_TIMING.plant.pressS);
});

test('plan: fases en orden, mecha agotada = suelta en el acto', () => {
  const p = planThrow(tr(FRAG), 0.1);
  assert.ok(p.prepEndS > 0 && p.prepEndS < p.cockEndS && p.cockEndS < p.windEndS && p.windEndS < p.releaseS);
  assert.ok(p.releaseS < p.followEndS && p.followEndS < p.endS);
  assert.equal(p.releaseS, throwReleaseDelayS(tr(FRAG), 0.1));
  // Con G se vuelve al arma de antes tras seguir el lanzamiento
  assert.equal(p.returnS, p.followEndS);
  const burnt = planThrow(tr(FRAG), 3, true);
  assert.equal(burnt.releaseS, 0);
  const under = planThrow(tr(C4), 0);
  assert.equal(under.releaseS, T.underBackS + T.underSwingS);
  assert.ok(under.windEndS < under.releaseS && under.followEndS > under.releaseS && under.endS > under.followEndS);
});

test('fotograma de soltar: el explosivo sale exactamente en releaseS, la mano se abre en ese instante', () => {
  for (const skin of [FRAG, MOLOTOV, C4]) {
    const t = tr(skin);
    for (const held of [0, 0.2, 1.5]) {
      const plan = planThrow(t, held);
      const before = sampleThrowMotion(t, held, plan.releaseS - 1e-4, plan, createThrowPose());
      const at = sampleThrowMotion(t, held, plan.releaseS, plan, createThrowPose());
      assert.equal(before.released, false, `${skin} ${held}`);
      assert.equal(before.open, false);
      assert.equal(at.released, true, `${skin} ${held}`);
      assert.equal(at.open, true);
    }
  }
});

test('por encima del hombro: el brazo va atrás y arriba y suelta por delante y arriba, a la derecha del centro', () => {
  const t = tr(FRAG);
  const plan = planThrow(t, 2);
  const wind = sampleThrowMotion(t, 2, plan.windEndS, plan, createThrowPose());
  const rel = sampleThrowMotion(t, 2, plan.releaseS, plan, createThrowPose());
  const fol = sampleThrowMotion(t, 2, plan.followEndS, plan, createThrowPose());
  // (el hombro derecho del pack queda detrás de la cámara: atrás = hacia la cámara, a la vista; delante = al alcance)
  assert.ok(wind.z > 0.06 && wind.y > 0.15, `atrás y arriba: ${wind.z} ${wind.y}`);
  assert.ok(rel.z < -0.04 && rel.y > 0.12 && rel.z < wind.z - 0.12, `delante y arriba: ${rel.z} ${rel.y}`);
  assert.ok(fol.y < 0, 'sigue hacia abajo');
  assert.ok(wind.twist < 0 && rel.twist > wind.twist, 'el cuerpo gira con el brazo');
});

/** Recorre la mantenida y el lanzamiento con pasos de 1/240 s: sin saltos de posición ni de giro. */
function sweep(skin, held) {
  // 'press': el C4 sostenido como siempre que al soltar se aprieta contra la superficie
  const t = skin === 'press' ? tr(C4) : tr(skin);
  const plan = planThrow(skin === 'press' ? pressTraits(t) : t, held);
  const out = createThrowPose();
  let prev = null;
  let worstPos = 0;
  let worstRot = 0;
  const speeds = [];
  const dt = 1 / 240;
  // mantener 0..held y lanzar 0..endS (la mantenida termina en la pose desde la que arranca el lanzamiento)
  const frames = [];
  for (let h = 0; h <= held + 1e-9; h += dt) frames.push([h, -1]);
  frames.push([held, -1]);
  for (let c = 0; c <= plan.endS + dt; c += dt) frames.push([held, c]);
  for (const [h, c] of frames) {
    const s = sampleThrowMotion(t, h, c, plan, out);
    const cur = { x: s.x, y: s.y, z: s.z, rx: s.rx, ry: s.ry, rz: s.rz, c };
    if (prev) {
      const d = Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
      worstPos = Math.max(worstPos, d);
      worstRot = Math.max(worstRot, Math.abs(cur.rx - prev.rx), Math.abs(cur.ry - prev.ry), Math.abs(cur.rz - prev.rz));
      if (c >= 0 && prev.c >= 0) speeds.push([c, d / dt]);
    }
    prev = cur;
  }
  return { plan, worstPos, worstRot, speeds };
}

test('sin saltos: posición y giro continuos desde mantener hasta recuperar (clic rápido y mantenido)', () => {
  for (const skin of [FRAG, SMOKE, MOLOTOV, PIPE, C4, CLAYMORE, 'press']) {
    for (const held of [0, 0.15, 0.5, 2]) {
      const { worstPos, worstRot } = sweep(skin, held);
      // Pasos de 1/240 s: un salto sería un corte; el latigazo llega a ~7 m/s y ~20 rad/s (3.5 cm y 0.1 rad por paso)
      assert.ok(worstPos < 0.035, `${skin} held=${held}: salto de ${worstPos.toFixed(4)} m`);
      assert.ok(worstRot < 0.1, `${skin} held=${held}: giro de ${worstRot.toFixed(4)} rad`);
    }
  }
});

test('latigazo: la mano va más rápido al soltar que al echar el brazo atrás o al acabar de seguir', () => {
  const { plan, speeds } = sweep(FRAG, 2);
  const near = (t0) => speeds.reduce((b, s) => (Math.abs(s[0] - t0) < Math.abs(b[0] - t0) ? s : b))[1];
  const atRelease = near(plan.releaseS);
  assert.ok(atRelease > 2 * near(plan.windEndS), `soltar ${atRelease} vs atrás ${near(plan.windEndS)}`);
  assert.ok(atRelease > 2 * near(plan.followEndS));
});

test('mano izquierda: apunta delante con el brazo atrás y se recoge al soltar; al colocar sostiene el explosivo', () => {
  const t = tr(FRAG);
  const plan = planThrow(t, 2);
  assert.equal(sampleThrowMotion(t, 0, -1, plan, createThrowPose()).aim, 0);
  assert.equal(sampleThrowMotion(t, 2, -1, plan, createThrowPose()).aim, 1);
  const after = sampleThrowMotion(t, 2, plan.followEndS, plan, createThrowPose());
  assert.ok(after.aim < 0.2 && after.tuck > 0.5, `${after.aim} ${after.tuck}`);
  const c4 = tr(C4);
  const cp = planThrow(c4, 1);
  assert.ok(sampleThrowMotion(c4, 1, -1, cp, createThrowPose()).support > 0.9);
  assert.ok(sampleThrowMotion(c4, 1, cp.releaseS, cp, createThrowPose()).support < 0.1);
  // Por debajo: el cuerpo baja un poco con el balanceo
  assert.ok(sampleThrowMotion(c4, 1, cp.releaseS, cp, createThrowPose()).dip < -0.03);
});

test('por debajo (C4 lanzado): la mano suelta subiendo hacia delante, como la salida del servidor (+0.16)', () => {
  const speedAt = (skin) => {
    const t = tr(skin);
    const plan = planThrow(t, 1);
    const e = 1e-3;
    const a = sampleThrowMotion(t, 1, plan.releaseS - e, plan, createThrowPose());
    const b = { ...sampleThrowMotion(t, 1, plan.releaseS + e, plan, createThrowPose()) };
    const back = sampleThrowMotion(t, 1, plan.windEndS, plan, createThrowPose());
    const v = { x: (b.x - a.x) / (2 * e), y: (b.y - a.y) / (2 * e), z: (b.z - a.z) / (2 * e) };
    const sp = Math.hypot(v.x, v.y, v.z);
    // Salida del servidor en el espacio de la cámara: delante (-Z) y algo arriba
    const sv = { x: 0, y: 0.16, z: -1 };
    const sl = Math.hypot(sv.x, sv.y, sv.z);
    const cos = (v.x * sv.x + v.y * sv.y + v.z * sv.z) / (sp * sl);
    assert.ok(v.y > 0, `${skin}: sube al soltar (${v.y.toFixed(2)})`);
    assert.ok(cos > 0.85, `${skin}: dirección ${cos.toFixed(2)}`);
    assert.ok(b.y > back.y + 0.08 && b.z < back.z - 0.15, `${skin}: balanceo desde abajo y atrás`);
    return sp;
  };
  assert.ok(speedAt(C4) > 1);
});

test('colocar: la Claymore baja con las dos manos, abre las patas antes de clavarla y el cuerpo baja; el C4 se aprieta delante', () => {
  const t = tr(CLAYMORE);
  const plan = planThrow(t, 0.5);
  const P = PLACE_TIMING.plant;
  assert.ok(Math.abs(plan.releaseS - (P.reachS + P.pressS)) < 1e-9);
  assert.equal(plan.releaseS, throwReleaseDelayS(t, 0.5));
  const hold = sampleThrowMotion(t, 0.5, -1, null, createThrowPose());
  assert.equal(hold.legs, 0, 'en la mano, plegadas');
  assert.ok(hold.support > 0.9, 'las dos manos');
  const reach = { ...sampleThrowMotion(t, 0.5, plan.windEndS, plan, createThrowPose()) };
  const at = { ...sampleThrowMotion(t, 0.5, plan.releaseS - 1e-4, plan, createThrowPose()) };
  assert.equal(reach.legs, 1, 'abiertas al llegar abajo');
  assert.ok(reach.y < hold.y - 0.1 && reach.z < hold.z - 0.1, 'abajo y delante');
  assert.ok(at.y < reach.y, 'se clava apretando');
  assert.ok(at.dip < -0.04, `de rodillas (${at.dip})`);
  assert.ok(at.support > 0.9 && at.released === false);
  const after = sampleThrowMotion(t, 0.5, plan.followEndS, plan, createThrowPose());
  assert.ok(after.support < 0.1 && after.released, 'suelta y vuelve');
  // C4 apretado: suelta en reach + press y la mano ya va delante
  const c4 = pressTraits(tr(C4));
  const cp = planThrow(c4, 0.5);
  assert.ok(Math.abs(cp.releaseS - (PLACE_TIMING.press.reachS + PLACE_TIMING.press.pressS)) < 1e-9);
  const pr = sampleThrowMotion(tr(C4), 0.5, cp.releaseS - 1e-4, cp, createThrowPose());
  assert.ok(pr.z < -0.2, `delante (${pr.z})`);
  assert.equal(pr.legs, 0);
});

test('al acabar: el brazo queda abajo y la siguiente sube (next 0 → 1 tras endS)', () => {
  const t = tr(FRAG);
  const plan = planThrow(t, 0.5);
  const end = sampleThrowMotion(t, 0.5, plan.endS, plan, createThrowPose());
  assert.equal(end.done, true);
  const mid = sampleThrowMotion(t, 0.5, plan.followEndS, plan, createThrowPose());
  assert.equal(mid.done, false);
  assert.equal(mid.hidden, true);
});
