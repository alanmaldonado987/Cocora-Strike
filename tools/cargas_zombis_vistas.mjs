// tools/cargas_zombis_vistas.mjs
// Las escenas de la pantalla de carga del Modo Zombie (tools/capture_cargas_zombis.mjs), en el Pueblo atómico de noche.
// `vista`: cámara p y a dónde mira t, como [x, altura sobre el suelo, z], y fov. `reparto`: quién sale (ver `stage` en
// tools/carga_zombis_scene.js); el que no lleva arma (`w`) es un zombi. `luces`: [x, alto, z, color, fuerza, alcance].

const v = (p, t, fov) => ({ p, t, fov });
/** Una persona con su arma. */
const p = (c, w, en, mira, extra = {}) => ({ c, w, en, mira, ...extra });
/** Un zombi (zombi1..zombi7: hombre, mujer, viejo, vieja, gordo, flaco y deforme). */
const z = (n, en, mira, extra = {}) => ({ c: `zombi${n}`, en, mira, ...extra });

const FUEGO = '#ff5a1e';
const ROJO = '#ff2a1a';

export const PERSONAJES = ['selva', 'oficial', 'montana', 'paisa', 'guerrillero', 'garra', 'maga', 'scout', 'drifter', 'neblina', 'zombi1', 'zombi2', 'zombi3', 'zombi4', 'zombi5', 'zombi6', 'zombi7'];

export const ESCENAS = [
  // 1. La línea de fuego: tres disparan a la horda que se les viene por la calle
  {
    vista: v([5.4, 1.5, -29.6], [-0.8, 1.25, -17], 44),
    reparto: [
      p('garra', 'lmg_m60', [2.6, -24.2], [1.5, -15], { dispara: true }),
      p('maga', 'shotgun', [0.2, -23.4], [-0.5, -15], { dispara: true, paso: 1.2 }),
      p('selva', 'assault_rifle', [-2.4, -24], [-2, -15], { dispara: true, modo: 'agachado' }),
      z(1, [0.6, -21.4], [0.2, -23.4], { golpea: true }),
      z(5, [-1.9, -20.4], [-2.4, -24], { paso: 0.4 }),
      z(2, [2.6, -19.8], [2.6, -24.2], { paso: 2.1, sin: ['armL'] }),
      z(6, [-0.4, -17.8], [0.2, -23.4], { paso: 3.3 }),
      z(3, [-3.6, -17], [-2.4, -24], { paso: 1.7 }),
      z(7, [1.8, -15.8], [0.2, -23.4], { paso: 0.9 }),
      z(4, [4.4, -16.8], [2.6, -24.2], { paso: 2.6 }),
      z(1, [-1.6, -13.6], [0, -24], { paso: 4.1 }),
      z(6, [3.2, -12.4], [0, -24], { paso: 5.2 })
    ],
    luces: [[0, 2.2, -12, ROJO, 60, 26], [6, 1.2, -19, FUEGO, 30, 14]]
  },
  // 2. Desde la horda: las espaldas de los zombis y, al fondo, los fogonazos
  {
    vista: v([0.8, 1.35, -9.6], [0, 1.3, -22], 52),
    reparto: [
      p('oficial', 'assault_rifle', [-1.6, -22.4], [-0.5, -10], { dispara: true }),
      p('guerrillero', 'lmg_m60', [1.4, -22.8], [0.8, -10], { dispara: true, paso: 1.4 }),
      p('scout', 'sniper', [3.8, -24], [2, -10], { modo: 'agachado', dispara: true }),
      z(5, [-0.9, -12], [-1.6, -22.4], { paso: 0.3 }),
      z(2, [1.9, -12.4], [1.4, -22.8], { paso: 1.9 }),
      z(7, [0.4, -14.6], [1.4, -22.8], { paso: 3.1, sin: ['armR'] }),
      z(3, [-2.6, -15.4], [-1.6, -22.4], { paso: 2.2 }),
      z(6, [3.1, -16], [3.8, -24], { paso: 4.4 }),
      z(1, [-0.6, -18.2], [-1.6, -22.4], { paso: 1.1, golpea: true }),
      z(4, [1.6, -19], [1.4, -22.8], { paso: 5 })
    ],
    luces: [[0, 2.4, -17, ROJO, 70, 24], [-5, 1, -20, FUEGO, 34, 14]]
  },
  // 3. De cerca: el zarpazo y la escopeta a quemarropa
  {
    vista: v([2.5, 1.5, -22.2], [0.1, 1.35, -23.6], 46),
    reparto: [
      p('paisa', 'shotgun', [-0.9, -24.3], [1, -22.9], { dispara: true }),
      z(7, [0.75, -23.05], [-0.9, -24.3], { golpea: true }),
      z(2, [1.6, -25.4], [-0.9, -24.3], { paso: 1.3, golpea: true }),
      z(5, [-0.3, -20.6], [-0.9, -24.3], { paso: 2.2 }),
      z(6, [-3, -22.2], [-0.9, -24.3], { paso: 0.6 }),
      p('neblina', 'pistol', [-2.9, -25.6], [1.6, -25.4], { dispara: true, paso: 2 })
    ],
    luces: [[-1, 2.2, -21.4, ROJO, 34, 16], [3.4, 0.8, -26, FUEGO, 12, 10]]
  },
  // 4. A ras de suelo: los que se arrastran sin piernas y la ametralladora que no para
  {
    vista: v([-0.4, 0.42, -18.2], [0.3, 1.05, -24], 62),
    reparto: [
      p('montana', 'lmg_m60', [0.4, -24.4], [0, -18], { dispara: true, pitch: -0.12 }),
      p('drifter', 'assault_rifle', [-2.6, -25.2], [-1.6, -18], { dispara: true, modo: 'agachado' }),
      z(3, [0.9, -20.2], [0.4, -24.4], { modo: 'arrastra', sin: ['legL', 'legR'] }),
      z(6, [-1.5, -21], [0.4, -24.4], { modo: 'arrastra', sin: ['legL', 'legR', 'armL'], paso: 1.6 }),
      z(1, [2.8, -21.6], [0.4, -24.4], { paso: 2.4, sin: ['armR'] }),
      z(5, [-3.6, -21.8], [-2.6, -25.2], { paso: 3.6, golpea: true })
    ],
    luces: [[0, 1.6, -22, ROJO, 50, 16], [3.5, 0.8, -24, FUEGO, 26, 10]]
  },
  // 5. Rodeados: espalda con espalda en mitad del cruce
  {
    vista: v([8.2, 5.6, -31.5], [0, 0.9, -23.6], 50),
    reparto: [
      p('garra', 'shotgun', [0.9, -23], [5, -19], { dispara: true }),
      p('oficial', 'assault_rifle', [-0.9, -23.2], [-6, -20], { dispara: true, paso: 1 }),
      p('maga', 'pistol', [0.2, -24.6], [1, -30], { dispara: true, paso: 2 }),
      p('scout', 'lmg_m60', [-0.6, -24.4], [-5, -29], { dispara: true, paso: 3 }),
      z(1, [3.6, -20.4], [0.9, -23], { paso: 0.5 }),
      z(2, [5.2, -23.2], [0.9, -23], { paso: 1.5 }),
      z(3, [4, -26.6], [0.2, -24.6], { paso: 2.5, sin: ['armL'] }),
      z(4, [0.6, -28.6], [0.2, -24.6], { paso: 3.5 }),
      z(5, [-3, -27.8], [-0.6, -24.4], { paso: 4.5 }),
      z(6, [-5.2, -24.6], [-0.6, -24.4], { paso: 5.5 }),
      z(7, [-4.4, -21], [-0.9, -23.2], { paso: 0.2 }),
      z(1, [-1.4, -18.8], [-0.9, -23.2], { paso: 1.2 }),
      z(6, [1.4, -18.4], [0.9, -23], { paso: 2.9, sin: ['armR'] }),
      z(5, [6.6, -19], [0.9, -23], { paso: 3.9 }),
      z(2, [-6.8, -28], [-0.6, -24.4], { paso: 4.9 }),
      z(7, [2.6, -31], [0.2, -24.6], { paso: 5.9 })
    ],
    luces: [[0, 3, -24, ROJO, 80, 22], [6, 1, -27, FUEGO, 36, 14]]
  },
  // 6. La retirada: corren hacia la cámara con la horda pisándoles los talones
  {
    vista: v([-0.6, 1.1, -30.6], [0.4, 1.3, -20], 47),
    reparto: [
      p('guerrillero', 'assault_rifle', [-1.6, -26.6], [-1.8, -34], { modo: 'corre', paso: 0.8 }),
      p('neblina', 'shotgun', [1.3, -25], [1.2, -34], { modo: 'corre', paso: 2.3 }),
      p('selva', 'lmg_m60', [0.2, -22.6], [0.6, -14], { dispara: true }),
      z(6, [-1.2, -21.8], [0.2, -22.6], { paso: 0.4, golpea: true }),
      z(1, [1.9, -21], [0.2, -22.6], { paso: 1.4 }),
      z(5, [-3.2, -20.2], [-1.6, -26.6], { paso: 2.4 }),
      z(2, [0.3, -18.8], [0.2, -22.6], { paso: 3.4, sin: ['armL'] }),
      z(7, [3.8, -18.6], [1.3, -25], { paso: 4.4 }),
      z(4, [-1.8, -16.6], [0.2, -22.6], { paso: 5.4 }),
      z(3, [2, -15.8], [0.2, -22.6], { paso: 0.9 }),
      z(1, [-4.4, -16], [-1.6, -26.6], { paso: 1.9 }),
      z(6, [0, -13.6], [0.2, -22.6], { paso: 2.9 })
    ],
    luces: [[0, 2.4, -16, ROJO, 70, 24], [-4, 1, -22, FUEGO, 30, 12]]
  }
];
