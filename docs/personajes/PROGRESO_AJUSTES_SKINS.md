# Progreso: ajustes P1/P2 de skins

Punto de partida: [AUDITORIA_INDIVIDUAL_SKINS.md](AUDITORIA_INDIVIDUAL_SKINS.md). Medidas con `tools/measure_skin_stretch.mjs` (los 20 cuerpos reales; 14+ estados con vault, trepar y abatido).
Meta por personaje: `head_end` 1,73–1,78 m · déficit de alcance ≤ 5 cm · ≤ 12 láminas y ≤ 10 cm · asimetría de reposo ≤ 10°. Reglas: no mover ni renombrar `.glb`; `bollo_yuca.glb` se queda (fuera del conteo jugable); ≤ 25 000 triángulos.
Formato: láminas / cm máx. (antes → después).

## P1: pesos y rig (reparación con `tools/fix_skin_weights.mjs`, que ahora ve vault/trepar/abatido)
- [x] novia: 215 / 22,1 → 145 / 21,7. NO llega a la meta. Reposo A, falda larga: el resto está en la falda (tronco medio/alto, baile raya, 16,7 cm) y en piernas al saltar (21,7 cm). `bodyOffsetZ −0,179` aplicado.
- [x] paisa: 80 / 17,9 → sin cambio (la reparación empeoraba el máximo a 22,9 cm y no se adoptó). Escala ya corregida en P0; alcance 8,2 → 4,2 cm con `reachScale`. NO llega a la meta (4 122 triángulos).
- [x] drifter: 42 / 25,0 → 26 / 23,3. NO llega: trepar sigue en 23 cm en tronco alto.
- [x] guerrillero: 60 / 14,1 → 52 / 13,9. NO llega. `bodyOffsetZ −0,137` aplicado (el alcance sube de 7,6 a 8,8 cm: al llevar el cuerpo atrás el hombro queda más lejos del arma).
- [x] Petro: 67 / 14,8 → 59 / 15,3. NO llega.
- [x] montana: 27 / 25,8 → 19 / 24,0; clip0 fuera; `bodyOffsetZ −0,164`. NO llega (trepar).
- [x] pibe: 35 / 18,4 → 41 / 12,5 (24 749 triángulos tras bajar de 26 939). Mejora el máximo; más láminas por la simplificación. `offsetY 0,034` NO es un error: es lo que sube el cuerpo para que sus pies queden en el suelo (la malla llega 3,4 cm por debajo del origen).
- [x] ejecutiva: 33 / 14,6 → 24 / 8,6 (máximo dentro de la meta; láminas no).

## P2
- [x] `reachScale` (1,6) registrado en paisa, guerrillero, maga, pibe, scout, operadora y neblina. Efectivo solo en paisa (8,2 → 4,2) y maga (7,4 → 5,3); en los otros cinco el límite no es el giro de la clavícula y el déficit no cambia.
- [x] neblina 30 000 → 24 750 triángulos; pibe 26 939 → 24 749 (también pasaba de 25 000).
- [x] clip0 fuera de selva, oficial y montana.
- [x] `doubleSided: false` en 14 cuerpos sin caras al revés; se queda en true en novia, maga, paisa (prendas abiertas), neblina (1 cara al revés) y pibe (3). NO verificado a ojo en el juego.
- [x] garra: `fingers: false` intacto en el registro; 6 láminas y 14,8 cm sin cambios respecto a la medida anterior (el pico es el caballito).
- [ ] Asimetría de reposo (pies de drifter 29°/−17°, novia −16°/30°; brazo derecho de ejecutiva): NO se tocó. Exige reescribir la pose de enlace del esqueleto en cada .glb.

## Validación
- [x] tabla antes/después (abajo) · [x] npm run check (ver CAMBIOS.md sección 26)

| id | láminas antes → después | cm máx. antes → después | head_end | déficit alcance antes → después |
|---|---|---|---|---|
| base | 5 → 5 | 5.702 → 5.702 | 1.744 | 3.7 → 3.7 |
| selva | 45 → 45 | 9.328 → 9.328 | 1.744 | 2.7 → 3.2 |
| oficial | 42 → 42 | 7.218 → 7.218 | 1.744 | 1.7 → 2.1 |
| montana | 27 → 19 | 25.775 → 24.046 | 1.744 | 1.6 → 2.0 |
| paisa | 80 → 80 | 17.884 → 17.884 | 1.744 | 8.2 → 4.2 |
| guerrillero | 60 → 52 | 14.091 → 13.934 | 1.744 | 7.6 → 8.8 |
| Abelardo | 44 → 44 | 7.542 → 7.542 | 1.744 | -0.7 → -0.2 |
| Petro | 67 → 59 | 14.842 → 15.253 | 1.744 | -0.3 → 0.2 |
| Uribe | 50 → 50 | 9.587 → 9.587 | 1.744 | 0.2 → 0.4 |
| garra | 6 → 6 | 14.834 → 14.834 | 1.744 | -1.6 → -1.3 |
| bollo | 28 → 28 | 12.453 → 12.453 | 1.744 | -1.1 → -1.7 |
| neblina | 4 → 4 | 5.618 → 6.372 | 1.744 | 5.3 → 5.7 |
| cunado | 26 → 26 | 10.758 → 10.758 | 1.744 | 1.8 → 2.1 |
| maga | 7 → 7 | 7.275 → 7.275 | 1.744 | 7.4 → 5.3 |
| drifter | 42 → 26 | 25.015 → 23.348 | 1.744 | 1.0 → 1.4 |
| pibe | 35 → 41 | 18.390 → 12.507 | 1.744 | 7.9 → 7.8 |
| scout | 0 → 0 | 5.100 → 5.100 | 1.744 | 7.6 → 8.1 |
| ejecutiva | 33 → 24 | 14.601 → 8.640 | 1.744 | 5.7 → 6.2 |
| novia | 215 → 145 | 22.121 → 21.714 | 1.744 | -3.2 → -2.6 |
| operadora | 0 → 0 | 6.272 → 6.272 | 1.744 | 7.6 → 8.0 |

