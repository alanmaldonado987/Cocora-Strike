// test/paracaidasVaiven.test.js
// Vaivén del cuerpo colgado del paracaídas (client/js/player/chuteSwing.js): péndulo con rebote, tirón de la apertura,
// piernas que se atrasan, mecido de fondo y mandos. Solo dibujo: no toca la simulación.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHUTE_SWING, createChuteSwing, stepChuteSwing } from '../client/js/player/chuteSwing.js';

const DT = 1 / 60;
/** Avanza `secs` segundos y devuelve lo que pidió `pick` en cada paso. */
function run(s, input, secs, pick = (x) => x.pitch) {
  const out = [];
  for (let i = 0; i < Math.round(secs / DT); i++) out.push(pick(stepChuteSwing(s, input, DT)));
  return out;
}
const span = (a) => Math.max(...a) - Math.min(...a);

test('vaivén: fuera del paracaídas no mueve nada', () => {
  const s = createChuteSwing(1.3);
  run(s, { active: false, fwd: 1, steer: 1 }, 2);
  for (const k of ['pitch', 'roll', 'legPitch', 'legRoll', 'legAlt', 'knee', 'flare', 'headTurn']) assert.equal(Math.abs(s[k]) < 1e-9, true, k);
});

test('vaivén: al abrirse, el tronco se va atrás, las piernas adelante, y en unos segundos se calma', () => {
  const s = createChuteSwing(0.4);
  const first = run(s, { active: true }, 1.2, (x) => ({ p: x.bodyPitch, l: x.legPitch }));
  const backMost = Math.min(...first.map((f) => f.p));
  assert.ok(backMost < -0.1 && backMost > -CHUTE_SWING.maxBody - 1e-9, `el tronco se va atrás ${backMost.toFixed(3)} rad`);
  assert.ok(Math.min(...first.map((f) => f.l)) < -0.15, 'las piernas se van adelante más que el tronco');
  // Rebota: después de irse atrás pasa al otro lado
  const second = run(s, { active: true }, 1.5, (x) => x.bodyPitch);
  assert.ok(Math.max(...second) > 0.02, 'vuelve y se pasa (rebote)');
  run(s, { active: true }, 9);
  assert.ok(Math.abs(s.bodyPitch) < 0.01 && Math.abs(s.legP) < 0.02, 'el tirón de la apertura ya se apagó');
});

test('vaivén: quieto bajo la tela sigue meciéndose un poco, sin ciclo corto', () => {
  const s = createChuteSwing(2.2);
  run(s, { active: true }, 14); // que pase la apertura
  const pitch = run(s, { active: true }, 12, (x) => x.pitch);
  const roll = run(s, { active: true }, 12, (x) => x.roll);
  const legs = run(s, { active: true }, 12, (x) => x.legAlt);
  assert.ok(span(pitch) > 0.03 && span(pitch) < 0.09, `cabeceo de fondo ${span(pitch).toFixed(3)} rad`);
  assert.ok(span(roll) > 0.04 && span(roll) < 0.12, `balanceo de fondo ${span(roll).toFixed(3)} rad`);
  assert.ok(span(legs) > 0.05, 'cada pierna se mece por su lado');
  assert.ok(s.knee > 0, 'las rodillas ceden');
});

test('vaivén: al virar el cuerpo se inclina de más y vuelve; las piernas se atrasan al lado contrario', () => {
  const s = createChuteSwing(0);
  run(s, { active: true }, 14);
  const base = s.bodyRoll;
  const turn = run(s, { active: true, steer: 1 }, 1.5, (x) => ({ r: x.bodyRoll - base, l: x.legR, head: x.headTurn }));
  assert.ok(Math.max(...turn.map((t) => t.r)) > 0.06, 'se inclina hacia el viraje');
  assert.ok(Math.min(...turn.slice(0, 20).map((t) => t.l)) < -0.01, 'las piernas arrancan hacia el otro lado');
  assert.ok(turn.at(-1).head > 0.8, 'la cabeza mira hacia el viraje');
  run(s, { active: true, steer: 1 }, 9);
  assert.ok(Math.abs(s.bodyRoll) < 0.01, 'sostenido el viraje, el péndulo vuelve al centro (la inclinación fija la da animation.js)');
});

test('vaivén: al frenar bajan los mandos y las piernas se recogen adelante', () => {
  const s = createChuteSwing(0);
  run(s, { active: true }, 14);
  const before = s.legPitch;
  run(s, { active: true, fwd: -1 }, 3);
  assert.ok(s.flare > 0.95, `frenada ${s.flare.toFixed(2)}`);
  assert.ok(s.legPitch < before - 0.05, 'piernas adelante para aterrizar');
});

test('vaivén: acotado y estable con pasos largos y entradas bruscas', () => {
  const s = createChuteSwing(5);
  let n = 0;
  for (const dt of [0.25, 0.1, 0.016, 0.2, 0.033]) {
    for (let i = 0; i < 200; i++) {
      n++;
      const flip = n % 7 < 3 ? 1 : -1;
      stepChuteSwing(s, { active: n % 97 !== 0, fwd: flip, steer: -flip }, dt);
      assert.ok(Number.isFinite(s.pitch) && Number.isFinite(s.legPitch));
      // (el tope del péndulo más el mecido de fondo, que suma dos ondas: 1,4 veces su amplitud)
      assert.ok(Math.abs(s.pitch) <= CHUTE_SWING.maxBody + CHUTE_SWING.ambientPitch * 1.4 + 1e-6, 'cabeceo dentro del tope');
      assert.ok(Math.abs(s.roll) <= CHUTE_SWING.maxBody + CHUTE_SWING.ambientRoll * 1.4 + 1e-6, 'balanceo dentro del tope');
      assert.ok(Math.abs(s.legPitch) <= CHUTE_SWING.maxLeg + 0.25 && Math.abs(s.legRoll) <= CHUTE_SWING.maxLeg + 0.05, 'piernas dentro del tope');
    }
  }
});

test('vaivén: al tocar el suelo se apaga sin rebote, y dos jugadores no se mecen igual', () => {
  const s = createChuteSwing(1);
  run(s, { active: true, steer: 1 }, 0.6);
  assert.ok(Math.abs(s.bodyRoll) > 0.03);
  const after = run(s, { active: false }, 1.6, (x) => x.bodyRoll);
  assert.ok(Math.abs(after.at(-1)) < 0.004, 'vuelve a cero');
  assert.ok(after.every((v, i) => i === 0 || Math.abs(v) <= Math.abs(after[i - 1]) + 0.02), 'sin rebote grande');

  const a = createChuteSwing(0.3);
  const b = createChuteSwing(3.9);
  run(a, { active: true }, 20);
  run(b, { active: true }, 20);
  assert.ok(Math.abs(a.pitch - b.pitch) > 0.002 || Math.abs(a.roll - b.roll) > 0.002);
  // Mismos datos, mismo resultado
  const c = createChuteSwing(0.3);
  run(c, { active: true }, 20);
  assert.equal(c.pitch, a.pitch);
});
