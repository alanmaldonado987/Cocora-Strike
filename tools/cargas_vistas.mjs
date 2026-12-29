// tools/cargas_vistas.mjs
// Encuadres de tools/capture_cargas.mjs. Cada uno: p (cámara) y t (a dónde mira) como [x, altura, z], fov vertical.
// La altura es sobre el suelo del punto, salvo con `base` (nivel fijo). `rotated`: coordenadas del Malecón (cx, cz).
// `columna` es el encuadre vertical de ese mapa en la portada (`columnaMovil`, el de la portada angosta); `filtro`, un retoque de color de sus imágenes.

const v = (p, t, fov, extra = {}) => ({ p, t, fov, ...extra });
const barco = (p, t, fov) => v(p, t, fov, { base: 21 }); // cubierta del Carguero
const malecon = (p, t, fov) => v(p, t, fov, { rotated: true, base: 0 });
const castillo = (p, t, fov) => v(p, t, fov, { base: 16 }); // calle del Castillo San Felipe

export const VISTAS = {
  cocora: {
    filtro: 'brightness(1.12) saturate(1.08)',
    columna: v([-40, 9, -48], [-62, 5, -66], 66),
    columnaMovil: v([-40, 9, -48], [-62, 5, -66], 66),
    fotos: [
      v([14, 7, -60], [2, 6, -92], 45), // letrero COCORA
      v([20, 14, -40], [56, 12, 6], 60), // árbol de Navidad
      v([-40, 9, -48], [-62, 1, -66], 55), // puente colgante
      v([-20, 20, 100], [0, 0, 20], 60), // el río y el árbol
      v([-90, 30, 60], [40, 8, -20], 60), // el valle con el letrero
      v([8, 8, 82], [-3, 2, 56], 55), // puente del sur
      v([195, 12, -128], [178, 3, -148], 60), // Finca La Palma
      v([-150, 9, -128], [-175, 3, -148], 60), // campamento maderero
      v([180, 14, 150], [162, 4, 132], 60), // ruinas andinas
      v([22, 8, 22], [2, 1, 14], 60) // helicóptero caído
    ]
  },
  malecon_rio: {
    columna: malecon([690, 14, 6], [736, 16, -22], 70),
    columnaMovil: malecon([690, 14, 6], [736, 16, -22], 70),
    fotos: [
      malecon([-200, 14, 0], [-240, 18, -50], 60), // Luna del Río
      malecon([-300, 30, -90], [-220, 10, -45], 60), // la Luna desde el río
      malecon([0, 30, 20], [-31, 2, -23], 60), // glorieta de la 72
      malecon([115, 12, -45], [145, 2, -72], 60), // skatepark
      malecon([195, 6, -45], [182, 5, -69], 55), // Shakira
      malecon([240, 14, -40], [200, 3, -66], 60), // locales de comida
      malecon([380, 30, 20], [427, 8, -37], 60), // Caño La Campiña
      malecon([600, 30, 30], [650, 10, -37], 60), // puente levadizo
      malecon([690, 18, 0], [736, 14, -22], 60), // Aleta del Tiburón
      malecon([-270, 45, 30], [-200, 5, -60], 60) // el malecón desde la ciudad
    ]
  },
  pueblo_atomico: {
    filtro: 'brightness(1.06)',
    columna: v([62, 3, 0], [0, 6, -6], 70),
    columnaMovil: v([62, 3, 0], [0, 6, -6], 70),
    fotos: [
      v([0, 14, -62], [0, 2, 0], 60),
      v([-42, 9, -34], [0, 2, -8], 60),
      v([75, 28, 60], [0, 0, 0], 50),
      v([-12, 18, -30], [24, 0, 10], 65),
      v([-90, 8, -70], [0, 5, 0], 55),
      v([0, 3, 40], [0, 4, 0], 65),
      v([-66, 5, 0], [0, 3, 0], 60),
      v([62, 2.5, 0], [0, 3, -6], 60),
      v([24, 5, -50], [0, 4, -10], 65),
      v([44, 7, 16], [0, 3, 6], 60)
    ]
  },
  carguero: {
    filtro: 'brightness(1.14) saturate(1.06)',
    columna: barco([-42, 12, 20], [0, 6, 6], 70),
    columnaMovil: barco([-42, 12, 20], [0, 6, 6], 70),
    fotos: [
      barco([46, 14, -52], [0, 4, 0], 50),
      barco([10, 9, -56], [-6, 3, -10], 60),
      barco([-24, 30, -30], [0, 0, 10], 55),
      barco([0, 12, 48], [0, 0, 0], 65),
      barco([0, 3, -48], [0, 6, 30], 65),
      barco([0, 8, -40], [0, 4, 40], 60),
      barco([20, 10, 8], [-10, 2, 0], 65),
      barco([30, 24, 75], [0, 0, 10], 50),
      barco([-42, 10, 20], [0, 4, 10], 55),
      barco([14, 2.5, -30], [10, 3, 20], 70)
    ]
  },
  // Sin `columna`: la portada sigue con sus cuatro mapas
  castillo_san_felipe: {
    filtro: 'brightness(1.1) saturate(1.06)',
    fotos: [
      castillo([-150, 62, 150], [0, 18, 40], 55), // el castillo entero desde el suroeste
      castillo([-112, 3, 54], [-20, 26, 62], 60), // pie de la rampa de acceso
      castillo([0, 16, 135], [14, 32, 80], 60), // recinto bajo y el bonete
      castillo([32, 38, 88], [-24, 14, 0], 65), // desde la cima hacia el norte
      castillo([22, 20, -124], [8, 18, 30], 60), // batería del norte
      castillo([150, 48, 70], [0, 16, 58], 55), // costado del este
      castillo([44, 27, 38], [8, 30, 76], 60), // plataforma alta y cañones
      castillo([-110, 3, 86], [-60, 20, 58], 60), // monumento a Blas de Lezo
      castillo([0, 170, 130], [0, 0, 10], 50), // desde arriba
      castillo([62, 16, 2], [20, 30, 70], 60) // baluarte del este
    ]
  }
};
