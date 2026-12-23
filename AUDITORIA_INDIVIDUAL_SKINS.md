# Auditoría individual de los 20 personajes jugables

Solo análisis: no se modificó, movió ni renombró ningún archivo del juego. Fecha de las medidas: 2026-12-19, rama `feat/texturas-casas-ventanas-puertas-paracaidas`.
Seguimiento: [PROGRESO_AUDITORIA_SKINS.md](PROGRESO_AUDITORIA_SKINS.md).

## 0. Resumen

- **No hay escala no uniforme en ningún nodo ni matriz de enlace** de los 20 `.glb` (armadura ×0,01 uniforme en todos). El estiramiento no viene de ahí.
- **Los pesos de piel suman 1 en todos** (tolerancia 2 %). El problema son pesos *mal repartidos*: láminas de malla que crecen 5–26 cm al animar, concentradas en la novia, la paisa, el drifter, el guerrillero y Petro.
- **El tamaño distinto sale de una línea de código**: `soldierAvatar.js:258` escala cada cuerpo para que la caja completa mida 1,78 m, *incluidos sombrero, moño y pelo*. La paisa (sombrero) queda 11 % más baja y la maga (sombrero de copa) con el cuerpo agrandado ×1,148.
- **Las manos «fuera de sitio» tienen dos causas medibles**: brazos cortos que no llegan al guardamanos (8 personajes con 5–8 cm de déficit; la mano se desliza por el cañón) y un centro de palma mal medido en mangas anchas (novia: 4,6 unidades de lado, ≈ cm; 6 personajes con la empuñadura 3,5–4,6 unidades más cerca de la muñeca que el soldado).
- **El anclaje de cadera entre paquetes de clips funciona**: al pasar de idle a sprint, trepar o baile, la cadera se mueve igual que en el soldado base (±0,5 cm). Excepción: nado (paisa +4,7 cm, pibe +2,8, maga −3,3, scout −2,8).
- **Hay un desfase fijo de cadera hacia delante** de 6–18 cm en 8 cuerpos (novia, montana, guerrillero, maga…), que es la distancia entre la raíz del avatar y su pelvis.
- **La herramienta `tools/measure_skin_stretch.mjs` mide el soldado base en lugar de 15 de los 20** (sección 6). Los números de este informe salen de una corrida corregida fuera del repo.

## 1. Tabla maestra (1 fila por personaje)

Cabeza = altura del hueso `head_end` en el juego, ya escalada (m). Sobrante = cuánto sube la malla por encima de `head_end` (sombrero, pelo). Déficit = distancia hombro→punto de apoyo del fusil menos longitud del brazo, en idle con fusil (la referencia, el soldado base, ya da +3,7). Láminas = triángulos que crecen >5 cm y >2,2 veces su arista, el peor de los 14 estados medidos; cm = el mayor crecimiento de una arista en esos estados.

| id | archivo | pose | huesos | escala cargador | cabeza (m) | sobrante (cm) | brazos I/D (cm) | piernas (cm) | cadera z vs base (cm) | déficit alcance (cm) | láminas / cm máx. | vértices cruzados | triángulos |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base | soldier.glb | T | 30 | 0,989 | 1,744 | 3,6 | 45,8 / 47,2 | 75,8 | 0 | +3,7 | 5 / 5,7 | 0 | 21 019 |
| selva | soldier_selva.glb | A | 30 | 1,017 | 1,766 | 1,4 | 47,4 / 47,9 | 77,0 | +6,5 | +2,7 | 28 / 8,8 | 0 | 10 516 |
| oficial | soldier_oficial.glb | A | 30 | 1,017 | 1,762 | 1,8 | 48,9 / 49,3 | 75,9 | +4,8 | +1,7 | 32 / 7,2 | 0 | 10 504 |
| montana | soldier_montana.glb | A | 30 | 1,017 | 1,764 | 1,6 | 48,3 / 49,3 | 78,2 | **+16,4** | +1,6 | 27 / **26,1** | 0 | 10 569 |
| paisa | character_paisa.glb | T | 30 | **0,892** | **1,573** | **20,7** | 41,2 / 39,5 | 68,5 | +3,6 | **+8,2** | **52** / 16,3 | 27 | 4 122 |
| guerrillero | character_guerrillero.glb | T | 30 | 1,024 | **1,806** | −2,6 | **42,5 / 48,5** | 79,5 | **+13,7** | +7,6 | 35 / 14,6 | 0 | 3 829 |
| Abelardo | character_alan.glb | A | 30 | 1,017 | 1,762 | 1,8 | 50,3 / 50,7 | 76,5 | +2,6 | −0,7 | 35 / 7,6 | 0 | 15 425 |
| Petro | character_daniel.glb | A | 30 | 1,047 | 1,766 | 1,4 | 50,9 / 52,4 | 78,5 | +5,0 | −0,3 | **48** / 13,6 | 0 | 10 468 |
| Uribe | character_luis.glb | A | 30 | 1,047 | 1,756 | 2,4 | 49,5 / 50,4 | 76,3 | +4,2 | +0,2 | 38 / 9,5 | 0 | 10 369 |
| garra | character_garra.glb | A | **24** | 0,989 | 1,753 | 2,7 | 50,2 / 50,8 | 75,0 | +2,6 | −1,6 | 6 / 14,9 | 0 | 10 046 |
| bollo | character_bollo.glb | A | 30 | 1,047 | 1,719 | 6,1 | 50,4 / 49,4 | 80,4 | +7,0 | −1,1 | 14 / 12,3 | 0 | 10 212 |
| neblina | character_neblina.glb | A | 30 | 1,047 | 1,765 | 1,5 | 43,8 / 45,1 | 79,1 | +4,7 | +5,3 | 3 / 5,1 | 0 | **30 000** |
| cunado | character_cunado.glb | A | 30 | 1,017 | 1,758 | 2,2 | 49,1 / 50,2 | 79,4 | +2,6 | +1,8 | 21 / 10,8 | 0 | 20 993 |
| maga | character_maga.glb | A | 30 | **1,148** | 1,668 | **11,2** | 41,9 / 43,0 | 79,3 | **+11,3** | +7,4 | 7 / 6,5 | 0 | 20 166 |
| drifter | character_drifter.glb | A | 30 | 0,989 | 1,766 | 1,4 | 49,8 / 50,5 | 75,1 | +8,1 | +1,0 | 38 / **25,3** | 2 | 24 936 |
| pibe | character_pibe.glb | A | 30 | 0,992 | 1,747 | 3,3 | 41,9 / 45,6 | 77,5 | +8,5 | +7,9 | 25 / 18,4 | 11 | 26 939 |
| scout | character_scout.glb | T | 30 | 1,060 | 1,765 | 1,5 | 41,1 / 42,3 | 79,1 | +2,6 | +7,6 | 0 / 5,2 | 0 | 24 948 |
| ejecutiva | character_ejecutiva.glb | A | 30 | 1,035 | 1,766 | 1,4 | 45,3 / 46,7 | 75,1 | +3,4 | +5,7 | 31 / 12,7 | 20 | 24 990 |
| novia | character_novia.glb | A | 30 | 1,047 | 1,764 | 1,6 | 52,0 / 52,8 | 78,5 | **+17,9** | −3,2 | **85** / 22,4 | **159** | 24 981 |
| operadora | character_operadora.glb | A | 30 | 1,060 | **1,692** | **8,8** | 39,2 / 41,1 | 77,1 | +5,9 | +7,6 | 0 / 6,1 | 0 | 24 962 |

Notas de lectura:
- Referencia sana: cabeza 1,74–1,77 m. La altura de la cabeza *en el juego* es lo que se ve como «más alto/bajo»: paisa (−19 cm), operadora (−7), maga (−10) y bollo (−3) quedan bajos por el sobrante; el guerrillero (+4) queda alto.
- El soldado base ya tiene 5 láminas al trepar y 3,7 cm de déficit; lo que importa es la diferencia con él.
- Ningún personaje tiene alias de huesos (todos usan los nombres canónicos); `rigProfile` no renombra nada. Todos conservan el hueso extra `headfront`. Sin huesos obligatorios faltantes en ninguno.
- Clips embebidos residuales: `soldier.glb` trae 7 (son los que el juego usa); `selva`, `oficial` y `montana` traen `Armature|clip0|baselayer` (72 canales) que nadie reproduce. Los otros 16 no traen ninguno.

## 2. Pose de reposo, giros y cadera por personaje

Giro de corrección que `clipRetarget.js` tiene que aplicar a cada brazo (grados sobre el eje del hueso, tras alinear la dirección con el soldado base; 0 = igual que el base). Columnas: brazo / antebrazo / mano.

| id | pose | brazo I | brazo D | caída del brazo en reposo | pies (giro I/D) | cadera local (cm; x,y,z) |
|---|---|---|---|---|---|---|
| base | T | 0/0/0 | 0/0/0 | 13,8° | 0/0 | −1,2 / 99,6 / −5,5 |
| selva | A | −35/−45/−65 | 41/54/77 | 60,4° | 19/2 | 0 / 97,2 / 1,0 |
| oficial | A | −36/−49/−79 | 36/48/83 | 60,6° | 16/−7 | −0,4 / 95,3 / −0,6 |
| montana | A | −43/−49/−75 | 41/44/83 | 67,2° | 12/3 | −0,4 / 98,3 / 10,8 |
| paisa | T | −4/−4/−4 | 4/3/3 | 15,8° | −1/−3 | 2,1 / 99,6 / −2,1 |
| guerrillero | T | 16/16/16 | −16/−17/−18 | 14,4° | 2/0 | −0,1 / 99,6 / 8,1 |
| Abelardo | A | −51/−61/−82 | 51/64/93 | 72,6° | 1/−3 | −1,1 / 96,4 / −2,8 |
| Petro | A | −53/−66/−82 | 46/61/77 | 73,5° | −1/−2 | −0,7 / 92,9 / −0,4 |
| Uribe | A | −49/−64/−78 | 48/63/79 | 72,5° | 7/5 | −0,4 / 94,8 / −1,2 |
| garra | A | −61/−79/−92 | 60/77/92 | 82,6° | 15/−9 | −0,4 / 100,3 / −2,9 |
| bollo | A | −39/−45/−65 | 35/37/53 | 54,3° | 8/**−22** | −0,4 / 97,3 / 1,5 |
| neblina | A | −40/−47/−63 | 40/47/65 | 63,9° | 8/1 | −0,4 / 97,7 / −0,7 |
| cunado | A | −40/−42/−53 | 39/45/62 | 60,4° | 18/−7 | 0 / 100,6 / −2,7 |
| maga | A | −43/−48/−63 | 39/49/67 | 59,4° | 0/18 | −0,7 / 91,4 / 5,1 |
| drifter | A | −44/−57/−74 | 46/60/88 | 62,7° | **29/−17** | −0,4 / 98,0 / 2,8 |
| pibe | A | −40/−42/−53 | 39/45/62 | 60,4° | 18/−7 | 0,4 / 93,5 / 3,2 |
| scout | T | 4/−3/−6 | −4/0/8 | 9,6° | 11/0 | −0,7 / 98,0 / −2,6 |
| ejecutiva | A | −42/−50/−66 | **75/92/107** | 79,2° | 15/21 | −0,4 / 98,5 / −2,0 |
| novia | A | −43/−39/−51 | 41/37/62 | 66,9° | −16/**30** | −0,7 / 95,5 / 11,9 |
| operadora | A | −32/−35/−47 | 26/36/48 | 49,9° | −2/13 | 0 / 94,4 / 0,5 |

Lectura:
- Los 16 cuerpos en pose A y los 4 en T (base, paisa, guerrillero, scout) conviven bien en reposo: la corrección ya está absorbida por `retargetClipsToBody`. Una corrección grande **no es un fallo por sí sola**; el síntoma es la **asimetría** entre lados: ejecutiva (brazo derecho con 41° más que el izquierdo), drifter (13°), bollo y selva (12°), novia y Abelardo (10–11°). Un lado con otro giro de reposo se dobla distinto con el mismo clip.
- Pies con giro lateral grande (punteras abiertas o cerradas al caminar): drifter 29°/−17°, novia −16°/30°, bollo 8°/−22°, ejecutiva 15°/21°, maga 0°/18°.
- Cadera z: la raíz del avatar está en el origen del modelo y la pelvis queda delante o detrás. Con 12–18 cm (novia, montana, guerrillero) el cuerpo se ve adelantado respecto a la cápsula. Es una **hipótesis a comprobar** contra el hitbox: `shared/hitbox.js` usa regiones fijas desde la posición del jugador, no huesos.
- Cambio de paquete de clips: la cadera (ancla `hipsRest`) no salta. Diferencia de cadera entre idle y sprint/trepar/baile respecto al base: ≤ 0,9 cm en los 20 (salvo nado, arriba).

## 3. Fichas de los personajes con fallos

Todas las cifras de estiramiento: crecimiento máximo de una arista en cm / triángulos «lámina», en el estado indicado (14 estados; ver sección 4).

### novia (la peor)
- Vestido largo con mangas anchas y velo. **159 vértices con peso dominante en un hueso del lado contrario**: la falda reparte a las dos piernas y las piernas se arrastran entre sí.
- **85 láminas en el peor estado** (trepar reja), 64 en sprint, 65 en el baile raya, 44 en nado. Zonas del barrido completo: 31 + 30 en tronco (medio/alto) hasta 17,5 cm (raya), 36 en pierna derecha hasta 11,8 cm (esprint), 20 en pierna izquierda hasta 13,8 cm.
- Ya en idle hay 16 láminas.
- Mano: centro de palma medido 4,6 cm de lado (`mountPos.x = −4,6`; el resto, ±1,2) y 8,1 de largo (soldado: 12,7): las mangas anchas contaminan la medida y el arma no queda centrada en la mano.
- Cadera 17,9 cm adelantada; pies con giros 16° y 30°.

### paisa
- Sombrero grande: la caja mide 2,00 m con 20,7 cm de sombrero sobre `head_end`. `scale` baja a 0,892: el cuerpo real queda a 1,573 m de cabeza y 68,5 cm de pierna (−7 cm).
- Brazos cortos (41,2/39,5 cm): déficit de alcance +8,2 cm; la mano de apoyo no llega al guardamanos.
- 27 vértices de pesos cruzados. Láminas en trepar (52), vault (40) y sprint (38); piernas hasta 11,9 cm en caballito. En nado la cadera queda 4,7 cm más alta que en el base.
- Solo 4 122 triángulos y T pose: ver §7 (conviene rehacerla con el refit existente).

### drifter
- Peor estiramiento sin contar la novia: **25,3 cm al trepar reja, 19 cm en el caballito, 18,6 en vault, 15,8 abatido**. El tronco se estira 11 cm al arrastrarse (zona tronco medio/alto).
- Pies con 29° y −17°; manos con 28° de diferencia entre antebrazo y mano; cadera +8 cm.
- Sin láminas en reposo: el problema aparece en las posturas extremas (pesos del torso/falda de la chaqueta).

### guerrillero
- 13 láminas ya en idle, 35 al trepar, 25 en raya. Barrido completo: 21 en tronco alto hasta 14,6 cm (raya) y 11 en mano izquierda hasta 8,6 cm (nado).
- Brazos desiguales: **42,5 cm el izquierdo, 48,5 el derecho (6 cm)**; déficit +7,6 cm. Cabeza a 1,806 m (4 cm sobre la media).
- Cadera +13,7 cm.

### Petro (character_daniel)
- 12 láminas en idle y 48 al trepar; el peor caso del barrido completo: brazo derecho + tronco hasta 15 cm al curarse; tronco 10,6 cm en caballito; mano izquierda 5,6 cm sin arma.

### montana
- **26 cm de estiramiento al trepar reja** y 12 cm en vault (pico del grupo de uniformes). Cadera 16,4 cm adelantada. Mano izquierda con láminas de 5,7 cm en vallenato.

### maga
- Sombrero de copa: 11,2 cm sobre `head_end`; la caja mide 1,55 m, así que el cargador la agranda ×1,148 (el cuerpo sin sombrero medía ~1,45 m). Brazos 41,9/43,0 cm: déficit +7,4 cm. Cadera +11,3 cm; en nado, −3,3 cm.
- Poco estiramiento (7 láminas): el rig está bien, la escala no.

### pibe
- Brazos 41,9/45,6 cm (3,7 cm de diferencia), déficit +7,9 cm. 11 vértices cruzados. Estiramientos: brazo derecho + tronco 15 cm al curarse, brazo izquierdo 10,6 cm abatido; 25 láminas al trepar (18,4 cm). `offsetY` = 0,034 (único con los pies fuera del cero: la malla se apoya 3 cm por debajo).
- Su corrección de giros es idéntica a la del cuñado (mismo rig de Meshy).

### ejecutiva
- **Brazo derecho con el reposo girado 75/92/107° frente a −42/−50/−66° del izquierdo.** 20 vértices cruzados; brazo izquierdo estirado 14,9 cm abatido (4 láminas); 31 láminas al trepar; déficit +5,7 cm.

### operadora, scout, neblina
- Sin estiramiento relevante (0, 0 y 3 láminas): el rig es el más sano. Su problema es el **alcance**: brazos de 39–44 cm (déficit +5,3 a +7,6 cm). La operadora además tiene el moño 8,8 cm sobre la cabeza (cabeza a 1,692 m) y neblina pesa 30 000 triángulos (el resto de Meshy, ≤ 27 000).

### selva, oficial, uribe, Abelardo
- Estiramiento moderado, todos con 12–14 láminas en idle (manos junto a las caderas por la pose A) y tronco al arrastrarse 6,5–9 cm. Bajo riesgo.

### garra
- 24 huesos, sin dedos (`hasFingers = false`): usa mano rígida y guantes de 5 dedos; rigidFist da el agarre. Reposo A más caído (82,6°) y las correcciones más grandes de todos (−61/−79/−92°). Solo 6 láminas, pero con un tirón de 13,3 cm en el caballito (brazo derecho + cabeza).

### bollo, cunado
- bollo: moño/gorro 6,1 cm, pie derecho con 22° de giro. cunado: 21 láminas al trepar (10,8 cm). Resto sano.

## 4. Validación cruzada de animaciones (6 estados críticos)

Medido con el avatar real (`soldierAvatar.js`, clips ya adaptados). Cada celda: **crecimiento máximo de una arista (cm) / láminas**. Idle y ADS con fusil (`assault_rifle`) y pistola; sprint = `anim_sprint_fluido`; vault y trepar = `MOVE_MODE.VAULT` y `VAULT_CLIMB` (`anim_saltar_muro_reja`); nado = `anim_nado_superficie_corriente`; abatido = `setDowned(true)` + arrastre (`downedPose.js`); emote = el peor de salsa, vallenato, caballito, porro y raya.

| id | idle fusil | idle pistola | sprint | vault | trepar | nado | abatido | emote (peor) |
|---|---|---|---|---|---|---|---|---|
| base | 4,2/0 | 4,2/0 | 4,2/0 | 4,2/0 | 5,7/5 | 4,2/0 | 4,8/0 | 4,6/0 |
| selva | 5,4/2 | 5,4/2 | 6,2/3 | 6,0/2 | 8,7/28 | 6,4/2 | 7,9/8 | 8,8/23 |
| oficial | 5,4/14 | 5,4/14 | 5,4/14 | 5,4/14 | 7,2/32 | 5,4/14 | 5,6/14 | 7,0/27 |
| montana | 9,6/8 | 8,8/8 | 8,5/8 | 12,0/9 | **26,1**/27 | 6,4/11 | 6,9/9 | 11,5/8 |
| paisa | 5,8/3 | 7,3/3 | 9,3/**38** | 15,5/**40** | 16,1/**52** | 13,3/27 | 12,5/8 | 16,3/49 |
| guerrillero | 8,6/13 | 8,6/13 | 8,6/13 | 8,6/13 | 10,6/35 | 8,6/15 | 9,1/15 | 14,6/25 |
| Abelardo | 5,5/14 | 5,5/14 | 5,5/14 | 5,5/16 | 7,6/35 | 5,5/14 | 5,9/18 | 6,8/24 |
| Petro | 7,7/12 | 9,5/18 | 8,4/16 | 8,4/22 | 13,1/**48** | 6,6/20 | 7,9/21 | 13,6/38 |
| Uribe | 6,0/14 | 6,0/14 | 6,0/14 | 6,0/17 | 9,5/38 | 7,2/16 | 6,5/14 | 9,5/30 |
| garra | 4,2/0 | 4,5/0 | 7,2/2 | 6,2/2 | 14,9/4 | 9,2/2 | 6,3/2 | 13,1/6 |
| bollo | 4,0/0 | 5,7/0 | 8,0/0 | 8,4/2 | 12,3/14 | 6,9/0 | 7,5/0 | 8,9/0 |
| neblina | 3,8/0 | 3,8/0 | 3,8/0 | 3,9/0 | 5,1/3 | 3,9/0 | 4,0/0 | 4,9/0 |
| cunado | 5,3/0 | 5,7/0 | 4,1/0 | 6,0/0 | 10,8/21 | 5,2/0 | 6,4/0 | 8,1/7 |
| maga | 3,8/0 | 3,8/0 | 4,1/0 | 4,5/0 | 6,1/6 | 4,1/0 | 3,9/0 | 6,5/7 |
| drifter | 10,2/0 | 9,2/0 | 11,5/0 | 18,6/5 | **25,3**/38 | 13,0/4 | 15,8/10 | 19,0/11 |
| pibe | 9,0/2 | 9,3/0 | 6,7/3 | 7,8/4 | 18,4/25 | 7,9/2 | 9,5/7 | 14,7/12 |
| scout | 3,9/0 | 3,9/0 | 3,9/0 | 4,8/0 | 5,2/0 | 3,9/0 | 4,3/0 | 4,1/0 |
| ejecutiva | 7,7/1 | 4,9/0 | 4,9/0 | 6,2/0 | 12,7/31 | 11,8/6 | 12,0/3 | 11,3/13 |
| novia | 8,1/16 | 9,9/13 | 14,1/**64** | 14,6/**46** | 22,4/**85** | 13,7/44 | 12,1/27 | 17,5/65 |
| operadora | 3,7/0 | 3,7/0 | 3,7/0 | 4,8/0 | 6,1/0 | 3,7/0 | 4,8/0 | 5,3/0 |

Conclusiones:
- **Sanos en los 6 estados** (≤ 7 cm, ≤ 7 láminas): neblina, scout, operadora, maga y el soldado base. Dentro de lo aceptable: bollo, cunado, garra (con el caballito).
- **Trepar (`VAULT_CLIMB`) es el estado que más rompe** a casi todos: no tiene clip propio (usa la pose de salto del soldado más las manos al borde, ver `soldierAvatar.js:1417`). Montana 26 cm y drifter 25 cm son los extremos. Conviene decidir si se arregla por pesos de cada skin o con un clip/IK de trepar.
- **Abatido** (`downedPose.js`) pone la cadera a 0,5 m y el torso a gatas con ángulos fijos y no tiene en cuenta la longitud de brazos: paisa 12,5, drifter 15,8, ejecutiva 12,0, novia 12,1 cm. Es independiente del rig (la cadera queda en el mismo punto para los 20).
- **Idle con fusil vs. pistola**: casi no cambia, salvo cuando la mano de apoyo debería ir a un sitio lejano (Petro 7,7→9,5; pibe 9,0→9,3; paisa 5,8→7,3): el IK de mano estira el brazo.
- **Emote** (los cinco son A-pose del paquete `emotes.anim.glb`): el caballito y la raya son los que más rompen; en estos bailes los pesos del tronco (guerrillero, novia, Petro) fallan.

## 5. Causas raíz (ordenadas por impacto)

1. **Escala por caja completa** (`client/js/player/soldierAvatar.js:258`): `scale = 1.78 / (box.max.y − box.min.y)` con `Box3.setFromObject(scene, true)`. El sombrero, el moño o el pelo cuentan como altura. Afecta: paisa (−11 %), maga (+15 %), operadora, bollo. Es también la razón de que el alto de ojos, la cámara y el `offsetY` varíen.
2. **Pesos de piel**: faldas y ropa suelta (novia, drifter, ejecutiva), solapas del chaleco y axilas (guerrillero, Petro), pierna-torso (paisa). El repositorio ya tiene herramientas (`tools/fix_skin_weights.mjs`, `tools/refit_character_rig.mjs`, `tools/lib/skinRepair.mjs`) pensadas para esto.
3. **Alcance del brazo** para el apoyo del arma (`tpSupport.js`, `SUPPORT_REACH = 0,97`): con brazos < 45 cm el punto de apoyo queda fuera, `slideToReach` lleva la mano hacia atrás por el cañón. 8 personajes con 5–8 cm de déficit.
4. **Centro de palma**: `measurePalm` promedia los vértices cuyo hueso dominante es la mano; mangas anchas y puños lo desplazan (novia −4,6 cm; ejecutiva, novia, pibe, operadora, neblina y maga quedan entre 8,0 y 9,1 unidades de largo frente a 12,7 del base). La empuñadura se apoya en un punto de la mano que no es la palma.
5. **Asimetrías de reposo** (ejecutiva, drifter, bollo, selva): el izquierdo y el derecho parten de giros distintos.
6. **Cadera adelantada** (novia, montana, guerrillero, maga): no rompe clips (están anclados), pero adelanta el cuerpo respecto a la cápsula y al hitbox.

## 6. Hallazgos sobre las herramientas (sin tocarlas)

- `tools/measure_skin_stretch.mjs` usa `loadAvatars()` de `tools/lib/avatarNode.mjs`, que llama a `preloadSoldierModel()` **sin ids**: solo se cargan el soldado base y los tres uniformes (`AUTO_VARIANT_COUNT`). Para paisa, guerrillero, Abelardo, Petro, Uribe, garra… la variante no está cargada y el avatar cae al soldado base, así que **la herramienta imprime exactamente los mismos números del soldado base** (21 019 triángulos, peor 4,6 cm) para 15 personajes. Arreglo: pasar los ids a `preloadSoldierModel(ids)` y esperar `ensureSoldierCharacter(id)` por cada uno.
- La lista de posturas de `skinStretch.mjs` no incluye trepar (`VAULT_CLIMB`), vault ni abatido, que son los estados con más estiramiento.
- `bollo_yuca.glb` (39,2 MB): sin referencias en el código (ya anotado en `ANALISIS_DESPLIEGUE_SERVIDOR.md`); excede los 25 MiB de Cloudflare Pages.

## 7. Plan de corrección priorizado

Orden: primero lo que rompe más y lo que arregla a varios personajes con un solo cambio.

**P0 (un cambio de código, varios personajes)**
1. *Escala sin sombrero/pelo.* Medir la altura con la caja de los vértices por debajo de `head_end` (o hasta `Head` + longitud de cabeza), no con la caja total. Arregla paisa, maga, operadora y bollo (cabeza a ~1,76 en todos). Comprobar `offsetY`, ojos de la cámara y `tpHolster`. Prueba nueva: altura de `head_end` en el juego entre 1,73 y 1,78 m para los 20.
2. *Herramienta de medida.* Cargar los 20 en `loadAvatars`/`measure_skin_stretch` y añadir `VAULT_CLIMB`, `vault` y abatido como posturas, con un umbral en prueba (por ejemplo, ≤ 15 láminas y ≤ 12 cm para entrar al selector).
3. *Palma.* Excluir de `measurePalm` los vértices más allá del 60 % de la mano hacia el antebrazo (puño/manga) y limitar el desvío lateral; comprobar novia, ejecutiva, pibe, operadora, neblina y maga.

**P1 (pesos por personaje, con `skinRepair`)**
4. novia (falda y piernas: 159 vértices cruzados, 85 láminas).
5. paisa (rehacer ajuste de piernas/torso con `refit_character_rig`; sombrero con escala corregida).
6. drifter (tronco y falda de la chaqueta; 25 cm al trepar).
7. guerrillero (tronco alto y mano izquierda; igualar brazos 42,5/48,5 cm).
8. Petro (brazo derecho + tronco).
9. montana (trepar 26 cm; cadera +16 cm).
10. pibe, ejecutiva (asimetría de brazo derecho), maga (déficit de alcance).

**P2 (reposo y ajustes menores)**
11. Reposo simétrico de brazos y pies en ejecutiva, drifter, bollo, selva y novia (mismo giro de reposo en I y D; pies a ±10°).
12. Alcance del brazo: añadir una opción por personaje (`reachScale` o alargar el brazo) para scout, operadora, neblina, paisa, guerrillero, maga y pibe, o dejar el IK actual si el aspecto es aceptable.
13. Recentrar la cadera en z (novia, montana, guerrillero, maga) o compensar con un `bodyOffsetZ` por personaje.
14. Reducir neblina a ≤ 25 000 triángulos. Quitar los clips `clip0` residuales de selva, oficial y montana.
15. Trepar: decidir si se hace un clip o se ajusta la pose para que los 20 sean ≤ 12 cm.

Criterio de «hecho» por personaje: cabeza entre 1,73 y 1,78 m, ≤ 5 cm de déficit de alcance, ≤ 12 láminas y ≤ 10 cm de estiramiento en los 14 estados, pies y brazos sin asimetría > 10°.

## 8. Estructura de carpetas

Base de la decisión (hechos del repositorio): no hay código que trate a un personaje por su nombre salvo `hasFingers`; `characterModels.js` es la única lista de archivos; `textureBudget.js` reconoce los cuerpos por el prefijo `characters/`; `loadCocoraGltf` y `assetUrl()` ya anteponen `__assetBase` (CDN) a la ruta; el cliente carga solo los uniformes de `auto` al arrancar y el resto bajo demanda (`ensureSoldierCharacter`); los paquetes de animación (`soldier_*.anim.glb`, `emotes.anim.glb`) viven en la misma carpeta y se nombran en `soldierAvatar.js`, `shared/emotes.js`, `parkourClips.js` y siete herramientas de `tools/`.

| | A: por familia | B: carpeta por personaje | C: híbrida con manifiesto |
|---|---|---|---|
| Archivos que cambian de ruta | 20 + paquetes | 20 + paquetes (y un `rig.json` por cada uno) | ninguno |
| Rutas a editar | `characterModels.js`, 7 herramientas, pruebas (`soldierClips`, `parkourClips`, `textureBudget`, `memoriaTexturas`) | las mismas, más cada `rig.json` | solo se añade `rigRegistry.js` |
| Añadir un personaje | copiar al grupo correcto + 1 línea | crear carpeta + `rig.json` + 1 línea | copiar el `.glb` + 1 línea en `characterModels.js` (+ entrada opcional en `rigRegistry.js`) |
| Excepciones por skin (escala, `hipsRest`, `handMount`, alcance) | no tienen sitio | en `rig.json` (20 peticiones más, o hay que inlinearlos) | en un solo archivo JS, tipado y probado |
| Rutas en el CDN | cambian (cuidado con la caché) | cambian y se multiplican los archivos | no cambia ninguna URL |
| FPS (≥ 30) | sin efecto | sin efecto; +20 peticiones si el JSON va aparte | sin efecto |

**Recomendación: opción C.** Las carpetas no cambian los FPS; los FPS dependen de triángulos (hoy 3 829–30 000 por cuerpo), texturas (`textureBudget.js`) y de cuántas variantes hay cargadas a la vez; eso se controla con los presupuestos y el límite de ≤ 25 000 triángulos, no con carpetas. Mover archivos cuesta rutas, caché de CDN y pruebas, y no resuelve el problema real: *dónde se guardan las excepciones de cada skin*. Un `rigRegistry.js` (o ampliar cada entrada de `CHARACTER_VARIANTS` con un campo opcional `rig`) permite:
- `heightFrom: 'head_end'`, `scaleOverride`, `bodyOffsetZ`, `hipsRest`, `handMount`, `reachScale`, `family: 'T' | 'A'`, `fingers: false`;
- cero rutas nuevas, nada que cambie en `__assetBase`/CDN, y una prueba única que recorre el registro (los umbrales de §7);
- añadir un personaje en un paso: `.glb` + una línea (el perfil se calcula solo, como ya hace `rigProfile.js`).

Dos cambios de organización seguros, sin tocar rutas del juego: sacar `bollo_yuca.glb` (39,2 MB, huérfano) de `characters/` hacia un archivo fuera de `client/` (o `_archive/` excluida del empaquetado del CDN), y dejar los paquetes `*.anim.glb` como están (los comparten todos los cuerpos). Si más adelante se quiere agrupar, B no aporta; A solo si el equipo prefiere ver las familias T/A a ojo, y entonces la carpeta debe ir con un redireccionador en `characterModels.js` para no romper el CDN.

## 9. Top 5 que necesitan ajuste urgente

1. **novia**: 85 láminas, 22 cm de estiramiento al trepar, 159 vértices cruzados, palma desplazada 4,6 cm, cadera +17,9 cm.
2. **paisa**: queda 11 % más baja por el sombrero (cabeza a 1,573 m), brazos cortos con +8,2 cm de déficit, 52 láminas al trepar y 38–40 en sprint y vault.
3. **drifter**: 25 cm al trepar, 19 en el caballito, pies a 29° y −17°.
4. **guerrillero**: 43 láminas en el barrido completo (tronco hasta 14,6 cm), brazos de 42,5 y 48,5 cm, cadera +13,7 cm.
5. **Petro** (empatado con **montana**, que llega a 26 cm al trepar): 48 láminas al trepar y 15 cm en el brazo derecho + tronco al curarse.

Siguientes: pibe, ejecutiva, maga (escala con sombrero y déficit de alcance), operadora (moño y alcance).
