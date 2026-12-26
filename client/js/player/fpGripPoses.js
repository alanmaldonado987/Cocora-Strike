// client/js/player/fpGripPoses.js
// Poses de dedos de los brazos del pack sin arma (client/assets/models/fp/arms.glb, fpArms.js), por tipo de agarre.
// Datos puros (sin three.js): se prueban en Node (test/fpGripPoses.test.js).
//
// - SOURCE_POSES: copiadas de los packs de DJMaesen (CC BY 4.0) con tools/measure_fp_grips.mjs: el giro local de los 16
//   huesos de cada mano en un instante de un clip del subfusil o del revólver (el mismo esqueleto que arms.glb: los
//   cuaterniones se copian tal cual), más la mano estirada (pose de unión de arms.glb). Ver POSE_SOURCES.
// - GRIP_POSES: los agarres del juego, compuestos de esas poses (POSE_RECIPES): una pose de partida y capas que acercan
//   la mano (o solo algunos dedos) a otra pose. Cada agarre trae las dos manos ('R', 'L') como Float32Array de 16
//   cuaterniones [x, y, z, w] en el orden de FINGER_BONES.
// - GAME_GRIPS: los nombres de agarre que ya usa viewmodel.js con los brazos del soldado (handGrip.js) y su agarre aquí.

/** Huesos de una mano (sin el prefijo R_ / L_), en el orden de cada pose. */
export const FINGER_BONES = Object.freeze([
  'thumb1', 'thumb2', 'thumb3', 'point1', 'point2', 'point3', 'middle1', 'middle2', 'middle3', 'palm',
  'ring1', 'ring2', 'ring3', 'pink1', 'pink2', 'pink3'
]);

/** Dedos -> índices en FINGER_BONES (para las capas que solo tocan algunos dedos). */
export const FINGER_GROUPS = Object.freeze({
  thumb: Object.freeze([0, 1, 2]),
  point: Object.freeze([3, 4, 5]),
  middle: Object.freeze([6, 7, 8]),
  ring: Object.freeze([9, 10, 11, 12]),
  pink: Object.freeze([13, 14, 15])
});

/**
 * De dónde sale cada pose medida (archivo de client/assets/models/fp/, clip de juego e instante en s). Instantes elegidos
 * con capturas (armas-cc0-analisis/fp_task4/poses): la mano quieta en el gesto, no de paso.
 */
export const POSE_SOURCES = Object.freeze({
  // Mano estirada: la pose de unión de la piel de arms.glb
  flat: Object.freeze({ file: 'arms.glb', clip: null, t: 0, note: 'pose de unión (dedos estirados)' }),
  // Quieto del subfusil: derecha en la empuñadura con el índice en el gatillo; izquierda rodeando el cargador
  rifle: Object.freeze({ file: 'smg.glb', clip: 'idle', t: 0, note: 'subfusil quieto: empuñadura (R) y cargador (L)' }),
  // Quieto del revólver: derecha en la empuñadura; izquierda envolviendo la derecha (agarre a dos manos)
  pistol: Object.freeze({ file: 'revolver.glb', clip: 'idle', t: 0, note: 'revólver quieto: empuñadura (R) y apoyo (L)' }),
  // Recarga en vacío del subfusil: la izquierda trae el cargador nuevo
  mag: Object.freeze({ file: 'smg.glb', clip: 'reload_empty', t: 0.9, note: 'subfusil: cargador nuevo en la mano (L)' }),
  // Recarga en vacío del subfusil: la izquierda tira del cerrojo con pulgar e índice
  pinch: Object.freeze({ file: 'smg.glb', clip: 'reload_empty', t: 1.6, note: 'subfusil: pinza sobre el cerrojo (L)' }),
  // Recarga del revólver: la izquierda lleva una bala entre los dedos hacia el tambor
  bullet: Object.freeze({ file: 'revolver.glb', clip: 'reload_insert', t: 0.2, note: 'revólver: bala entre los dedos (L)' })
});

// <generado por tools/measure_fp_grips.mjs: no editar a mano>
export const SOURCE_POSES = Object.freeze({
  flat: Object.freeze({
    R: [[0.23922, -0.2156, 0.24968, 0.91321], [0.00666, 0.15124, -0.00102, 0.98847], [-0.01075, 0.16582, 0.00181, 0.9861], [-0.01114, 0.03285, -0.37871, 0.92487], [-0.04963, 0.22353, 0.0114, 0.97337], [-0.03149, 0.14206, 0.00452, 0.98935], [-0.0122, 0.12622, -0.46057, 0.87852], [-0.03419, 0.19472, 0.00679, 0.98024], [-0.01167, 0.13835, 0.00163, 0.99031], [0.50932, 0.85831, -0.0555, -0.02857], [-0.04177, 0.97449, 0.09693, -0.19807], [0.01293, 0.24873, -0.00332, 0.96848], [0.00316, 0.11564, -0.00037, 0.99329], [-0.14685, 0.91794, 0.12724, -0.34589], [-0.02128, 0.16517, 0.00356, 0.98603], [0.02497, 0.26704, -0.00692, 0.96334]],
    L: [[0.23922, 0.2156, -0.24968, 0.91321], [0.00666, -0.15124, 0.00102, 0.98847], [-0.01075, -0.16582, -0.00181, 0.9861], [-0.01114, -0.03285, 0.37871, 0.92487], [-0.04963, -0.22353, -0.0114, 0.97337], [-0.03149, -0.14206, -0.00452, 0.98935], [-0.0122, -0.12622, 0.46057, 0.87852], [-0.03419, -0.19472, -0.00679, 0.98024], [-0.01167, -0.13835, -0.00163, 0.99031], [-0.50932, 0.85831, -0.0555, 0.02857], [0.04177, 0.97449, 0.09693, 0.19807], [0.01293, -0.24873, 0.00332, 0.96848], [0.00316, -0.11564, 0.00037, 0.99329], [0.14685, 0.91794, 0.12724, 0.34589], [-0.02128, -0.16517, -0.00356, 0.98603], [0.02497, -0.26704, 0.00692, 0.96334]]
  }),
  rifle: Object.freeze({
    R: [[0.31079, -0.12253, 0.28204, 0.89936], [-0.29478, 0.23039, 0.07437, 0.92439], [-0.0227, 0.32048, 0.16793, 0.93198], [-0.0374, -0.0218, -0.38012, 0.92393], [0.01924, 0.62625, -0.04941, 0.77782], [0.00543, 0.40677, -0.01736, 0.91335], [0.19489, 0.60878, -0.43771, 0.6323], [-0.01548, 0.28277, -0.00101, 0.95906], [-0.01119, 0.563, -0.00371, 0.82637], [0.50932, 0.85831, -0.0555, -0.02857], [0.0605, -0.71298, -0.11536, 0.68898], [0.00807, 0.31723, -0.008, 0.94828], [0.00315, 0.36059, 0.00043, 0.93272], [0.05773, -0.74058, -0.15433, 0.65145], [0.01074, 0.3322, -0.02078, 0.94292], [0.02567, 0.39513, -0.00347, 0.91826]],
    L: [[0.17087, 0.12237, -0.1958, 0.95786], [0.16977, -0.10698, -0.19988, 0.95905], [-0.06655, -0.48866, -0.08245, 0.86602], [0.14377, -0.56722, 0.35724, 0.72799], [0.0178, -0.33288, 0.01682, 0.94265], [-0.03032, -0.55847, 0.00963, 0.82891], [0.20769, -0.65322, 0.36618, 0.62935], [0.02258, -0.28031, 0.00245, 0.95964], [-0.00559, -0.66144, 0.02409, 0.74959], [-0.40284, 0.91204, -0.07672, 0.00363], [0.07868, 0.71513, 0.03743, 0.69354], [0.03554, -0.47693, 0.05959, 0.8762], [-0.05212, -0.57408, 0.03399, 0.81643], [0.1773, 0.77459, 0.07375, 0.60261], [-0.02126, -0.48298, 0.0037, 0.87537], [0.0258, -0.59079, -0.00237, 0.80641]]
  }),
  pistol: Object.freeze({
    R: [[0.27688, -0.12758, 0.30616, 0.90185], [-0.21676, 0.10981, 0.0936, 0.9655], [0.0024, 0.42468, 0.11511, 0.89799], [-0.12633, 0.02034, -0.44023, 0.88872], [0.04826, 0.29019, -0.05075, 0.9544], [-0.01399, 0.25354, -0.00376, 0.96722], [0.11767, 0.59747, -0.43602, 0.66263], [-0.00048, 0.33805, -0.13247, 0.93176], [-0.07343, 0.52156, 0.06108, 0.84785], [0.48005, 0.8703, -0.10224, 0.04086], [0.022, -0.68368, -0.13004, 0.71777], [0.05478, 0.25517, -0.05034, 0.96403], [0.00315, 0.36059, 0.00043, 0.93272], [0.02786, -0.70617, -0.09985, 0.70041], [0.01122, 0.35424, -0.02052, 0.93486], [0.02551, 0.35656, -0.00454, 0.93391]],
    L: [[0.23164, 0.22147, -0.08794, 0.94317], [-0.24972, -0.00445, -0.13301, 0.95913], [-0.01857, 0.01431, -0.0427, 0.99881], [0.00294, -0.17598, 0.33707, 0.92488], [-0.04963, -0.22353, -0.0114, 0.97337], [0.02411, -0.24864, 0.11463, 0.96149], [0.05041, -0.36615, 0.38768, 0.84445], [0.00591, -0.08966, 0.08635, 0.9922], [0.01478, -0.49365, 0.141, 0.85803], [-0.4722, 0.87511, -0.07913, 0.07037], [0.11262, 0.90103, 0.08242, 0.41069], [0.07173, -0.19823, 0.0667, 0.97525], [0.00787, -0.179, 0.06521, 0.98165], [0.29656, 0.84666, 0.07719, 0.43504], [-0.02154, -0.26972, -0.00127, 0.9627], [0.02343, -0.09938, 0.01106, 0.99471]]
  }),
  mag: Object.freeze({
    R: [[0.31079, -0.12253, 0.28204, 0.89936], [-0.29478, 0.23039, 0.07437, 0.92439], [-0.00304, 0.23757, 0.13776, 0.96155], [-0.0374, -0.0218, -0.38012, 0.92393], [0.00544, 0.39739, -0.05274, 0.91611], [-0.00098, 0.06181, -0.01816, 0.99792], [0.19489, 0.60878, -0.43771, 0.6323], [-0.01548, 0.28277, -0.00101, 0.95906], [-0.01119, 0.563, -0.00371, 0.82637], [0.50932, 0.85831, -0.0555, -0.02857], [0.0605, -0.71298, -0.11536, 0.68898], [0.00807, 0.31723, -0.008, 0.94828], [0.00315, 0.36059, 0.00043, 0.93272], [0.05773, -0.74058, -0.15433, 0.65145], [0.01074, 0.3322, -0.02078, 0.94292], [0.02567, 0.39513, -0.00347, 0.91826]],
    L: [[0.2189, 0.09912, -0.34385, 0.90776], [0.03585, -0.15699, -0.07087, 0.9844], [-0.00545, -0.33974, -0.04143, 0.93959], [0.05072, -0.25815, 0.40222, 0.87693], [0.0134, -0.39704, 0.0694, 0.91507], [-0.02957, -0.61505, 0.01173, 0.78785], [0.15491, -0.41698, 0.41264, 0.7949], [0.07259, -0.2449, 0.01414, 0.96672], [0.07396, -0.62848, 0.02342, 0.77395], [-0.43625, 0.89841, -0.03667, -0.03474], [0.06895, 0.88633, 0.08048, 0.45076], [0.03668, -0.49364, 0.0589, 0.86689], [-0.02077, -0.27512, 0.02335, 0.9609], [0.14708, 0.85587, 0.06616, 0.4914], [-0.02107, -0.11404, -0.00466, 0.99324], [0.02545, -0.6664, -0.00486, 0.74514]]
  }),
  pinch: Object.freeze({
    R: [[0.31079, -0.12253, 0.28204, 0.89936], [-0.29478, 0.23039, 0.07437, 0.92439], [-0.0227, 0.32048, 0.16793, 0.93198], [-0.0374, -0.0218, -0.38012, 0.92393], [0.00544, 0.39739, -0.05274, 0.91611], [-0.00098, 0.06181, -0.01816, 0.99792], [0.19489, 0.60878, -0.43771, 0.6323], [-0.01548, 0.28277, -0.00101, 0.95906], [-0.01119, 0.563, -0.00371, 0.82637], [0.50932, 0.85831, -0.0555, -0.02857], [0.0605, -0.71298, -0.11536, 0.68898], [0.00807, 0.31723, -0.008, 0.94828], [0.00315, 0.36059, 0.00043, 0.93272], [0.05773, -0.74058, -0.15433, 0.65145], [0.01074, 0.3322, -0.02078, 0.94292], [0.02567, 0.39513, -0.00347, 0.91826]],
    L: [[0.21429, 0.11912, -0.27819, 0.92871], [0.05609, -0.10794, -0.02648, 0.99222], [-0.05266, -0.49294, -0.15318, 0.85485], [0.18618, -0.4948, 0.33813, 0.77858], [0.04345, -0.55539, -0.00505, 0.83044], [-0.04405, -0.36332, 0.00345, 0.93062], [0.14219, -0.39241, 0.41719, 0.80731], [0.02181, -0.62464, -0.00634, 0.78058], [-0.0121, -0.42564, 0.02157, 0.90455], [-0.43625, 0.89841, -0.03667, -0.03474], [0.00124, 0.92072, 0.06283, 0.38512], [0.12715, -0.64944, 0.00812, 0.74967], [-0.04286, -0.28969, 0.01465, 0.95605], [0.14389, 0.88568, 0.05372, 0.43815], [-0.02141, -0.44005, 0.00266, 0.89771], [0.02574, -0.44109, 0.00216, 0.89709]]
  }),
  bullet: Object.freeze({
    R: [[0.31122, -0.31341, 0.19832, 0.87498], [-0.1688, 0.11572, 0.04595, 0.97775], [-0.03667, 0.12126, 0.14189, 0.98174], [-0.12633, 0.02034, -0.44023, 0.88872], [0.04826, 0.29019, -0.05075, 0.9544], [-0.01443, 0.0859, -0.00134, 0.9962], [0.11767, 0.59747, -0.43602, 0.66263], [-0.00048, 0.33805, -0.13247, 0.93176], [-0.07343, 0.52156, 0.06108, 0.84785], [0.48005, 0.8703, -0.10224, 0.04086], [0.022, -0.68368, -0.13004, 0.71777], [0.05478, 0.25517, -0.05034, 0.96403], [0.00315, 0.36059, 0.00043, 0.93272], [0.02786, -0.70617, -0.09985, 0.70041], [0.01122, 0.35424, -0.02052, 0.93486], [0.02551, 0.35656, -0.00454, 0.93391]],
    L: [[0.23686, 0.11445, -0.07082, 0.96218], [-0.33394, -0.18084, -0.1268, 0.91635], [-0.01258, 0.15038, -0.04483, 0.98753], [0.10352, -0.03117, 0.42397, 0.8992], [0.0591, -0.36646, -0.01521, 0.92843], [0.01127, -0.10581, 0.04369, 0.99336], [0.10315, -0.06325, 0.41927, 0.89976], [-0.00782, -0.397, 0.09509, 0.91285], [0.04395, -0.30443, 0.12932, 0.94269], [-0.42438, 0.89989, -0.07208, -0.07008], [0.07579, 0.90929, -0.05557, 0.40541], [0.08802, -0.43773, 0.06193, 0.89264], [0.02304, -0.40559, 0.06151, 0.91169], [0.24824, 0.90083, 0.02667, 0.35521], [-0.02079, -0.56631, 0.00576, 0.82391], [0.02478, -0.24275, 0.00755, 0.96974]]
  })
});
// </generado>

/**
 * Agarres del juego: [pose de partida, ...capas]; capa = [pose, peso 0..1, dedo?, de qué dedo?] (acerca la mano, o solo
 * ese dedo, a la otra pose con interpolación esférica; con "de qué dedo", las tres falanges de ese otro dedo de la otra
 * pose: los dedos de este esqueleto comparten ejes, así se cierra el índice como el medio). Por mano; la que falta usa
 * la de 'relaxed'.
 */
export const POSE_RECIPES = Object.freeze({
  // Suelta: a medio camino entre el agarre y la mano estirada
  relaxed: { R: [['rifle'], ['flat', 0.55]], L: [['rifle'], ['flat', 0.55]] },
  open: { R: [['flat'], ['rifle', 0.12]], L: [['flat'], ['rifle', 0.12]] },
  // Mano que suelta el explosivo: la abierta pasada de largo lejos del puño (dedos estirados)
  release: { R: [['flat'], ['rifle', -0.35]], L: [['flat'], ['rifle', -0.35]] },
  // Empuñadura de fusil / ametralladora / lanzacohetes (índice en el gatillo)
  rifle: { R: [['rifle']], L: [['rifle']] },
  // Empuñadura de pistola (sin índice suelto)
  pistol: { R: [['pistol']], L: [['pistol']] },
  // Apoyo bajo el guardamanos: la mano del cargador del subfusil algo más abierta (la C bajo el cañón)
  handguard: { L: [['rifle'], ['flat', 0.2]], R: [['rifle'], ['flat', 0.2]] },
  // Empuñadura delantera vertical (RPG-7) o cargador: la mano del cargador del subfusil tal cual
  tube: { L: [['rifle']], R: [['pistol']] },
  // Granada, venda o botiquín en la palma: la empuñadura de pistola algo abierta y el índice cerrado como el medio
  grenade: { R: [['pistol'], ['pistol', 1, 'point', 'middle'], ['flat', 0.2]], L: [['mag']] },
  // Caja (cargador de la M249, cohete, botiquín) en la mano
  mag: { L: [['mag']], R: [['pistol'], ['flat', 0.2]] },
  // Caja grande por su costado (la de cinta de la M249, 34 cm de ancho): palma plana contra ella y los dedos a medio
  // cerrar por su borde de abajo
  boxside: { L: [['flat'], ['mag', 0.45]], R: [['flat'], ['mag', 0.45]] },
  // Pinza: anilla del seguro, cerrojo, tapa
  pinch: { L: [['pinch']], R: [['pinch']] },
  // Índice y pulgar sobre una pieza fina (anilla de la granada, bala)
  pin: { L: [['bullet']], R: [['bullet']] },
  // Mechero: la mano del cargador con el pulgar de la pinza (sobre la ruedecilla)
  lighter: { L: [['mag'], ['pinch', 1, 'thumb']], R: [['mag'], ['pinch', 1, 'thumb']] },
  // Rollo de venda en la mano que da las vueltas
  roll: { R: [['pistol'], ['pistol', 1, 'point', 'middle'], ['flat', 0.35]], L: [['mag'], ['flat', 0.2]] },
  // Puño (volante, manubrio): la empuñadura de pistola con el índice cerrado como el medio
  fist: { R: [['pistol'], ['pistol', 1, 'point', 'middle']], L: [['pistol'], ['pistol', 1, 'point', 'middle']] },
  // Puño de pelea (a puños): el puño de los mandos con los cuatro dedos apretados más allá del agarre (lo contrario de
  // abrir la mano), sin mango dentro; la izquierda, la derecha reflejada
  punch: {
    R: [['pistol'], ['pistol', 1, 'point', 'middle'], ['flat', -0.3, 'point'], ['flat', -0.3, 'middle'], ['flat', -0.3, 'ring'], ['flat', -0.3, 'pink']],
    L: [['pistol@R'], ['pistol@R', 1, 'point', 'middle'], ['flat@R', -0.3, 'point'], ['flat@R', -0.3, 'middle'], ['flat@R', -0.3, 'ring'], ['flat@R', -0.3, 'pink']]
  },
  // Mandos de los vehículos (tarea 16): el mismo puño en las dos manos (la izquierda, la derecha reflejada: la izquierda
  // del revólver sujeta la otra mano, no un mango) sobre el aro, los puños y las palancas
  grip: { R: [['pistol'], ['pistol', 1, 'point', 'middle']], L: [['pistol@R'], ['pistol@R', 1, 'point', 'middle']] },
  // Mando del dron (fpInteract.js): los dedos rodean la empuñadura (el puño de los mandos) y el pulgar casi estirado
  // sobre la palanca
  thumbs: {
    R: [['pistol'], ['pistol', 1, 'point', 'middle'], ['flat', 0.8, 'thumb']],
    L: [['pistol@R'], ['pistol@R', 1, 'point', 'middle'], ['flat@R', 0.8, 'thumb']]
  },
  // Maneta de freno: el puño con índice y medio a medio abrir, apoyados en la maneta por delante
  lever: {
    R: [['pistol'], ['pistol', 1, 'point', 'middle'], ['flat', 0.6, 'point'], ['flat', 0.6, 'middle']],
    L: [['pistol@R'], ['pistol@R', 1, 'point', 'middle'], ['flat@R', 0.6, 'point'], ['flat@R', 0.6, 'middle']]
  }
});

/** Nombres de agarre de viewmodel.js (brazos del soldado, handGrip.GRIP_POSES) -> agarre de los brazos del pack. */
export const GAME_GRIPS = Object.freeze({
  R: Object.freeze({ handle: 'rifle', forend: 'handguard', cup: 'grenade', fist: 'fist', relaxed: 'relaxed' }),
  L: Object.freeze({ handle: 'rifle', forend: 'handguard', cup: 'mag', fist: 'fist', relaxed: 'relaxed' })
});

/**
 * Interpolación esférica del cuaternión `i` de `a` hacia el de `b` (camino corto), escrita en `out` (puede ser `a`).
 * @param {Float32Array | number[]} out
 * @param {ArrayLike<number>} a
 * @param {ArrayLike<number>} b
 * @param {number} i índice del cuaternión
 * @param {number} t 0..1
 */
export function slerpAt(out, a, b, i, t) {
  const o = i * 4;
  const ax = a[o], ay = a[o + 1], az = a[o + 2], aw = a[o + 3];
  let bx = b[o], by = b[o + 1], bz = b[o + 2], bw = b[o + 3];
  let cos = ax * bx + ay * by + az * bz + aw * bw;
  if (cos < 0) {
    cos = -cos;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let k0 = 1 - t;
  let k1 = t;
  if (cos < 0.9995) {
    const ang = Math.acos(cos);
    const sin = Math.sin(ang);
    k0 = Math.sin((1 - t) * ang) / sin;
    k1 = Math.sin(t * ang) / sin;
  }
  const x = ax * k0 + bx * k1, y = ay * k0 + by * k1, z = az * k0 + bz * k1, w = aw * k0 + bw * k1;
  const n = Math.hypot(x, y, z, w) || 1;
  out[o] = x / n; out[o + 1] = y / n; out[o + 2] = z / n; out[o + 3] = w / n;
  return out;
}

/**
 * Pose medida como Float32Array (16 cuaterniones). 'pose@R' / 'pose@L' = la de la otra mano reflejada: los huesos de las
 * dos manos de este esqueleto son simétricos (en la pose de unión el giro de cada hueso de la izquierda es el de la
 * derecha con y, z cambiados de signo), así una mano copia el agarre que solo se midió en la otra.
 */
function sourceArray(name, side) {
  const at = name.indexOf('@');
  if (at >= 0) {
    const from = name.slice(at + 1);
    if (from !== 'R' && from !== 'L') throw new Error(`fpGripPoses: espejo desconocido ${name}`);
    const out = sourceArray(name.slice(0, at), from);
    for (let i = 0; i < out.length; i += 4) {
      out[i + 1] = -out[i + 1];
      out[i + 2] = -out[i + 2];
    }
    return out;
  }
  const src = SOURCE_POSES[name]?.[side];
  if (!src) throw new Error(`fpGripPoses: sin pose medida ${name}/${side}`);
  return Float32Array.from(src.flat());
}

/**
 * Compone un agarre a partir de su receta (POSE_RECIPES) para una mano.
 * @param {Array<[string, number?, string?]>} layers
 * @param {'R' | 'L'} side
 * @returns {Float32Array}
 */
export function composePose(layers, side) {
  const out = sourceArray(layers[0][0], side);
  for (let k = 1; k < layers.length; k++) {
    const [name, w = 1, finger, fromFinger] = layers[k];
    let b = sourceArray(name, side);
    let idx = finger ? FINGER_GROUPS[finger] : null;
    if (finger && !idx) throw new Error(`fpGripPoses: dedo desconocido ${finger}`);
    if (fromFinger) {
      // Las tres falanges del otro dedo, en el sitio de las de este
      const from = FINGER_GROUPS[fromFinger]?.slice(-3);
      if (!from) throw new Error(`fpGripPoses: dedo desconocido ${fromFinger}`);
      idx = idx.slice(-3);
      const copy = Float32Array.from(b);
      for (let j = 0; j < 3; j++) copy.set(b.subarray(from[j] * 4, from[j] * 4 + 4), idx[j] * 4);
      b = copy;
    }
    const n = idx ? idx.length : FINGER_BONES.length;
    for (let j = 0; j < n; j++) slerpAt(out, out, b, idx ? idx[j] : j, w);
  }
  return out;
}

/** Agarres listos: nombre -> { R, L } (Float32Array de 16 cuaterniones). Vacío hasta que se generan las poses. */
export const GRIP_POSES = Object.freeze(
  Object.keys(SOURCE_POSES).length
    ? Object.fromEntries(
        Object.entries(POSE_RECIPES).map(([name, r]) => [
          name,
          Object.freeze({ R: composePose(r.R || POSE_RECIPES.relaxed.R, 'R'), L: composePose(r.L || POSE_RECIPES.relaxed.L, 'L') })
        ])
      )
    : {}
);

/**
 * Agarre de los brazos del pack para un nombre de juego o propio (los propios pasan tal cual).
 * @param {string} name
 * @param {'R' | 'L'} side
 */
export function gripPoseName(name, side) {
  if (GRIP_POSES[name]) return name;
  return GAME_GRIPS[side][name] || 'relaxed';
}

/**
 * Acerca la pose actual `cur` a `target` (los 16 huesos) con el factor `k` (0..1): el suavizado entre agarres.
 * Sin asignaciones (escribe en `cur`).
 * @param {Float32Array} cur
 * @param {Float32Array} target
 * @param {number} k
 */
export function stepPose(cur, target, k) {
  const n = FINGER_BONES.length;
  if (k >= 1) {
    cur.set(target);
    return cur;
  }
  for (let i = 0; i < n; i++) slerpAt(cur, cur, target, i, k);
  return cur;
}
