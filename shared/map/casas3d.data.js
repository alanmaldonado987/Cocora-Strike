// shared/map/casas3d.data.js
// GENERADO por tools/bake_casas_3d.mjs. No editar a mano.
// Casas de "Modelos 3D/Elementos 3D/Casas 3D" horneadas a client/assets/models/structures/<clave>.glb:
// dims = tamaño del modelo en metros (x, y, z; base en y = 0, centrado en XZ) y doors = hojas de puerta que se
// quitaron del modelo (caja [x0, y0, z0, x1, y1, z1] en esas coordenadas): el juego pone ahí sus puertas.
// @ts-check

/** @type {Readonly<Record<string, { dims: number[], doors: number[][] }>>} */
export const CASAS_3D = Object.freeze({
  "finca_destructible": {
    "dims": [
      13.4,
      7.93,
      11.01
    ],
    "doors": [
      [
        -0.65,
        0.58,
        1.896,
        0.65,
        2.92,
        2.094
      ]
    ]
  },
  "finca_modular_v1": {
    "dims": [
      10.974,
      6.49,
      9.187
    ],
    "doors": [
      [
        -0.8,
        0.25,
        1.64,
        0,
        2.65,
        1.785
      ],
      [
        0,
        0.25,
        1.64,
        0.8,
        2.65,
        1.785
      ],
      [
        -1.112,
        0.25,
        -0.097,
        -0.968,
        2.65,
        0.803
      ],
      [
        -1.112,
        0.25,
        -2.947,
        -0.968,
        2.65,
        -2.047
      ]
    ]
  },
  "finca_modular_v2": {
    "dims": [
      13.57,
      7.143,
      11.768
    ],
    "doors": [
      [
        -0.864,
        0.36,
        2.381,
        -0.006,
        2.76,
        2.539
      ],
      [
        0.006,
        0.36,
        2.381,
        0.864,
        2.76,
        2.539
      ],
      [
        -0.514,
        0.36,
        -4.917,
        0.492,
        2.76,
        -4.763
      ],
      [
        -4.414,
        0.36,
        -1.262,
        -3.458,
        2.76,
        -1.118
      ],
      [
        1.928,
        0.36,
        0.146,
        2.072,
        2.76,
        1.102
      ],
      [
        1.928,
        0.36,
        -3.104,
        2.072,
        2.76,
        -2.148
      ]
    ]
  }
});
