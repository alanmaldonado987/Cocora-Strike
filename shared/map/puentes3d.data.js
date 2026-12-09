// shared/map/puentes3d.data.js
// GENERADO por tools/bake_casas_3d.mjs (npm run puentes). No editar a mano.
// Puentes de "Modelos 3D/Elementos 3D/Puentes" horneados a client/assets/models/structures/<clave>.glb, con el
// largo a lo largo de X (base en y = 0, centrados en XZ). deck: tablero, de x = -half a +half; endY = altura de
// sus extremos, width = ancho, profile = altura cada `step` m (por donde se camina).
// @ts-check

/** @type {Readonly<Record<string, { folder: string, dims: number[], deck: { half: number, endY: number, width: number, step: number, profile: number[] } }>>} */
export const PUENTES_3D = Object.freeze({
  "puente_madera_v1": {
    "folder": "V1_destructible-3d-wooden-bridge",
    "dims": [
      20.063,
      7,
      2.5
    ],
    "deck": {
      "half": 9.969,
      "endY": 2.9,
      "width": 2.2,
      "step": 0.5,
      "profile": [
        2.8,
        3,
        3.2,
        3.6,
        3.6,
        3.6,
        3.6,
        3.6,
        3.6,
        3.574,
        3.528,
        3.487,
        3.449,
        3.416,
        3.387,
        3.362,
        3.342,
        3.325,
        3.313,
        3.304,
        3.3,
        3.304,
        3.311,
        3.323,
        3.339,
        3.359,
        3.384,
        3.412,
        3.445,
        3.482,
        3.523,
        3.568,
        3.6,
        3.6,
        3.6,
        3.6,
        3.6,
        3.6,
        3.4,
        3
      ]
    }
  },
  "puente_madera_v2": {
    "folder": "V2_destructible-3d-wooden-bridge",
    "dims": [
      17.156,
      4.73,
      6.856
    ],
    "deck": {
      "half": 6.328,
      "endY": 0.349,
      "width": 1.7,
      "step": 0.5,
      "profile": [
        0.349,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.409,
        0.349
      ]
    }
  }
});
