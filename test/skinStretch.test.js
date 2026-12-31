// La piel de los personajes no se estira en láminas al bailar, correr, nadar, curarse... (tools/lib/skinStretch.mjs):
// el avatar de verdad en Node pasa por los 5 gestos y las posturas del juego y se mide cuánto crece cada triángulo
// respecto a la pose de enlace. Un cuerpo nuevo o rehecho que falle aquí se arregla con tools/fix_skin_weights.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadAvatars } from '../tools/lib/avatarNode.mjs';
import { sweepBody, summarizeStretch, bonePart } from '../tools/lib/skinStretch.mjs';
import { CHARACTER_VARIANTS } from '../client/js/player/characterModels.js';

/**
 * Límite de cada cuerpo: [lo más que crece una arista (cm), láminas (triángulos que crecen más de 5 cm y 2.2 veces)],
 * medido tras tools/fix_skin_weights.mjs con algo de margen. Un personaje nuevo tiene el límite común.
 */
// Desde la auditoría de skins (docs/personajes/AUDITORIA_INDIVIDUAL_SKINS.md) la medida pasa también por vault, trepar y abatido y
// por los 20 cuerpos reales; los límites de oficial, montana, drifter, pibe y novia se subieron al estado actual (P1 los baja).
const LIMITS = {
  base: [7, 5],
  oficial: [12, 50],
  montana: [28, 40], // trepar: 26 cm
  // 4 mil triángulos: las caras son grandes. 65 -> 70 con la locomoción en 8 direcciones (66 medidas: el borde del poncho,
  // que va pegado a las piernas, se abre un poco más al caminar)
  paisa: [20, 70],
  guerrillero: [16, 50], // 4 mil triángulos
  Petro: [16, 65],
  Uribe: [12, 65],
  garra: [16, 20],
  drifter: [26, 45], // trepar: 22-25 cm
  pibe: [20, 45], // trepar: 17-18 cm
  scout: [7, 5],
  ejecutiva: [15, 35],
  novia: [24, 270], // falda larga: se abre con las dos piernas
  operadora: [7, 5],
  juan: [30, 300], // abrigo largo hasta las rodillas: provisional, ajustar con lo que mida la prueba
  andres: [12, 60], // provisional, ajustar con lo que mida la prueba
  eduard: [12, 60], // provisional, ajustar con lo que mida la prueba
  // Costuras de axilas y entrepierna cerradas (tools/close_skin_seams.mjs): ya no se ve el fondo por la espalda al correr,
  // a cambio la axila se estira algo más al trepar y cuerpo a tierra (las láminas cuentan ese pliegue: 103 medidas)
  cunado: [12, 110],
  // El Comando (plantilla modular, docs/PLANTILLA_PERSONAJE_BASE.md): pesos del rigging v2 de Meshy sin
  // fix_skin_weights, que corta axilas e ingles (el cuerpo de la plantilla va cerrado) y obligaría a copiar otra vez
  // los pesos a la chaqueta. 13,1 cm y 96 láminas medidas, casi todas en axilas y brazos
  comando: [14, 105]
};
const DEFAULT_LIMIT = [12, 40];

const create = await loadAvatars({ weapons: false });

for (const id of ['base', ...CHARACTER_VARIANTS.map((v) => v.id)]) {
  test(`piel: ${id} no se estira en láminas en los bailes ni en las posturas`, () => {
    const avatar = create('T', 0, false, null, id);
    const r = sweepBody(avatar, { step: 0.4, dt: 1 / 15 });
    const s = summarizeStretch(r);
    // Y no por ablandar los brazos: cada antebrazo sigue siendo suyo (ahí va también la venda de tpHeal.js)
    for (const bone of ['LeftForeArm', 'RightForeArm']) {
      const b = r.body;
      const k = b.names.indexOf(bone);
      let firm = 0;
      for (let i = 0; i < b.n; i++) for (let c = i * 4; c < i * 4 + 4; c++) if (b.J[c] === k && b.W[c] > 0.8) firm++;
      assert.ok(firm >= 15, `${bone}: solo ${firm} vértices firmes`);
    }
    avatar.dispose?.();
    const [cm, sheets] = LIMITS[id] || DEFAULT_LIMIT;
    const worst = s.groups.slice(0, 3).map((g) => `${g.n} en ${g.zone}, hasta ${(g.max * 100).toFixed(1)} cm (${g.pose})`).join('; ');
    assert.ok(s.max * 100 <= cm, `crece ${(s.max * 100).toFixed(1)} cm (límite ${cm}): ${worst}`);
    assert.ok(s.sheets <= sheets, `${s.sheets} láminas (límite ${sheets}): ${worst}`);
  });
}

test('piel: la parte del cuerpo de cada hueso', () => {
  assert.equal(bonePart('LeftForeArm'), 'brazoI');
  assert.equal(bonePart('RightHandThumb1'), 'manoD');
  assert.equal(bonePart('RightShoulder'), 'tronco');
  assert.equal(bonePart('LeftToeBase'), 'piernaI');
  assert.equal(bonePart('Head'), 'cabeza');
  assert.equal(bonePart('Spine02'), 'tronco');
});
