# Pesos de la piel en la muñeca

Cómo se reparte la piel de la muñeca entre la mano y el antebrazo en los 20 personajes, cómo se mide, cómo se corrige y qué cuidar al hacer un personaje nuevo. Herramientas: `tools/lib/wristWeights.mjs`, `tools/medir_munecas.mjs`, `tools/fix_munecas.mjs` y `tools/capturar_munecas.mjs`. Prueba: `test/munecas.test.js`.

## Qué son los pesos

Cada vértice de la piel se mueve con uno o varios huesos, y el peso dice cuánto con cada uno. Blender lo pinta con colores: rojo es que ese hueso lo mueve entero y azul es que no lo mueve. Verde es la mitad.

En la muñeca se ve así:

- **Bien:** el rojo de la mano empieza en la muñeca y pasa a azul en una franja corta. Al doblar la mano, la piel dobla en la muñeca.
- **Mal:** el peso de la mano sube por el antebrazo, en cian, verde o amarillo. Al doblar la mano, medio antebrazo se dobla con ella, como si fuera de goma.

La referencia fue un video corto de *weight paint* en Blender con tres antebrazos lado a lado: el primero de goma y los otros dos bien.

## Cómo estaban los personajes

El 30 de diciembre de 2026, 17 de los 20 cortaban bien en la muñeca. Los otros tres:

| Personaje | Qué pasaba | Por qué |
|---|---|---|
| Guerrillero, brazo izquierdo | El 10 % de la mano llegaba a 12,4 cm antes de la muñeca | Lleva un reloj en esa muñeca y el rigging automático de Meshy se confundió con él. El brazo derecho, sin reloj, estaba bien |
| Ejecutiva, los dos brazos | El 10 % llegaba a 9,4 y 6,6 cm, por dentro de la manga del saco | El puño de la camisa y el borde de la manga, junto a la mano |
| Novia, los dos brazos | El 10 % llegaba a 14,4 y 24,6 cm: toda la manga acampanada pesaba a la mano | La manga cuelga alrededor de la mano y está unida a ella. `build_meshy_character.mjs --mangas-anchas` hace que siga al brazo |

Además, `tools/fix_skin_weights.mjs` difunde los pesos para que la piel no se estire en láminas, y esa difusión también sube un poco el peso de la mano por el antebrazo. Por eso conviene medir la muñeca después de pasarlo.

## Medir

```
node tools/medir_munecas.mjs                 # los 20
node tools/medir_munecas.mjs ejecutiva novia # algunos
node tools/medir_munecas.mjs --glb ruta/al/personaje.glb   # un GLB suelto, p. ej. recién salido de Meshy
node tools/medir_munecas.mjs --json
```

Por cada brazo da tres medidas en centímetros, con el cuerpo a 1,744 m hasta `head_end`:

- **mano 10 %:** hasta cuánto antes de la muñeca hay piel que la mano mueve al menos un 10 %. Límite: 5 cm.
- **mano 50 %:** lo mismo con la mitad del peso. Límite: 1,5 cm.
- **antebrazo en la mano:** hasta cuánto después de la muñeca el antebrazo todavía mueve el 10 % de la palma. No tiene límite: es informativo.

Se mide en la pose de enlace del GLB (la de las matrices inversas de la piel). Si el GLB no tiene `head_end`, la escala sale de la altura de la malla (1,78 m). Si no encuentra los huesos `ForeArm` y `Hand` con los nombres del juego (un GLB con nombres de Mixamo, por ejemplo), dice «sin brazo». El eje va del hueso `ForeArm` (el codo) al hueso `Hand` (la muñeca). Solo cuenta la piel y la ropa del brazo: vértices a menos de 0,45 antebrazos del eje y con al menos el 90 % de su peso en la cadena brazo, antebrazo y mano. El hueso de la mano incluye los dedos (`…HandFingers1`, `…HandThumb1` y demás). Las medidas se calculan en `measureWrist` y `measureWrists` de `tools/lib/wristWeights.mjs`; los límites están en `WRIST_LIMITS`.

Si algún cuerpo se pasa del límite, el comando termina con código 1.

Medidas tras la corrección, izquierda / derecha:

| Personaje | Mano 10 % (cm) | Mano 50 % (cm) | Antebrazo en la mano (cm) |
|---|---|---|---|
| base | 2,3 / 2,6 | 0 / 0 | 8,4 / 7,7 |
| selva | 2,3 / 0,6 | 0 / 0 | 6,6 / 8,9 |
| oficial | 1,8 / 2 | 0 / 0 | 10,6 / 7 |
| montana | 2,2 / 2,1 | 0 / 0 | 5,9 / 5,7 |
| paisa | 4,7 / 2,1 | 0 / 0 | 1,8 / 4,6 |
| guerrillero | 4 / 1,6 | 0,1 / 0 | 6,2 / 1,9 |
| Abelardo | 2,2 / 2,2 | 0 / 0 | 7,1 / 8,4 |
| Petro | 0,7 / 1,3 | 0 / 0 | 8,2 / 6,5 |
| Uribe | 2,2 / 2,2 | 0 / 0 | 7,4 / 6,7 |
| garra | 0,9 / 1,5 | 0 / 0,3 | 3,6 / 3,1 |
| bollo | 1 / 3,4 | 0 / 0 | 4,8 / 4,2 |
| neblina | 3,6 / 4 | 0,5 / 0,4 | 3,1 / 3,7 |
| cunado | 3,6 / 2,7 | 0,1 / 0,3 | 4,2 / 3,4 |
| maga | 1,1 / 1,8 | 0 / 0 | 3,2 / 2,1 |
| drifter | 2,8 / 3,2 | 0,5 / 0,9 | 4,2 / 3,9 |
| pibe | 0,9 / 1,2 | 0 / 0,5 | 5,4 / 3,8 |
| scout | 4,1 / 2,4 | 0,4 / 0,3 | 3,5 / 3,1 |
| ejecutiva | 4 / 4,2 | 0,4 / 0,2 | 4 / 4,3 |
| novia (excepción) | 14,4 / 24,6 | 1 / 3 | 10,8 / 10,2 |
| operadora | 4,2 / 3,3 | 0 / 0 | 4,1 / 3,6 |

Garra es el ejemplo de muñeca limpia: el rojo empieza en la muñeca y casi no queda nada por encima.

## Ver

```
node tools/capturar_munecas.mjs [carpeta] [--ids ejecutiva,guerrillero,garra] [--glb <carpeta con .glb>]
```

Deja `munecas_izquierda.png` y `munecas_derecha.png` en la carpeta (por defecto `capturas/munecas/`, que no va a git). Cada imagen tiene una fila por personaje con cinco cuadros:

1. **Peso de la mano**, pintado como en Blender sobre el GLB tal cual, con la malla de alambre encima.
2. **Reposo:** el avatar del juego en reposo con fusil, sin el arma.
3. **Doblada 70° abajo.**
4. **Doblada 60° arriba.**
5. **Girada 85°.**

La cámara mira el antebrazo de perfil, por el eje del doblez. La herramienta levanta su propio servidor del juego en el puerto 3191 (otro con `PORT=…`), con una carpeta de cuentas temporal, y lo cierra al terminar. Con `--glb` sirve los `.glb` de esa carpeta en lugar de los del juego: así se compara antes y después sin tocar el juego.

Al leer las imágenes:

- En los cuerpos de pocos triángulos (el Guerrillero tiene unos 3.000 vértices) el color se reparte a lo largo de cada triángulo. Un triángulo largo del antebrazo se ve en degradé aunque solo su vértice de la muñeca pese a la mano. Para el número exacto, usa `medir_munecas`.
- En el brazo derecho el avatar cruza el fusil por el pecho, y el cuerpo tapa parte del antebrazo en los cuadros 2 a 5. El mapa de pesos sí se ve.
- Al girar la mano 85° la muñeca se aplana en los 20 cuerpos, Garra incluida. No es cosa de los pesos: sus esqueletos no tienen hueso de giro del antebrazo (*twist bone*), y todo el giro cae en la muñeca. La plantilla de personaje nueva sí lo trae (`ForeArmTwist`, ver [PLANTILLA_PERSONAJE_BASE.md](PLANTILLA_PERSONAJE_BASE.md)), y reparte el giro por el antebrazo. Con los cuerpos de ahora, las animaciones no deberían girar tanto la mano.

## Corregir

```
node tools/fix_munecas.mjs ejecutiva
node tools/fix_munecas.mjs guerrillero --lado izq
node tools/fix_munecas.mjs novia --salida /otra/carpeta   # escribe en otra carpeta en vez de en el juego
```

Trabaja sobre el `.glb` que usa el juego. No hace falta el `rigged.glb` de Meshy ni Blender, y no deshace lo que hicieron `fix_skin_weights.mjs` ni `close_skin_seams.mjs`: solo toca los vértices que pesaban a la mano por encima de la rampa. Pasarlo dos veces no cambia nada. Comprime con meshopt igual que las demás herramientas de personajes.

Qué hace `fixWrist`:

1. Por cada vértice calcula dónde está a lo largo del antebrazo.
2. El peso de la mano no puede pasar de una rampa suave que va de 0, a 6,5 cm antes de la muñeca, a 1, a 6 cm después. Con esa rampa, el 10 % queda a unos 4 cm antes de la muñeca y el 50 % justo en ella.
3. Lo que sobra pasa al antebrazo, o al hueso de giro `ForeArmTwist` si el cuerpo lo tiene (es el que mueve la piel junto a la muñeca). Sale primero del hueso de la mano y, si no alcanza, de los dedos, sin bajarlos de 0,53. Así la base del pulgar, que en algunos cuerpos nace pegada a la muñeca, sigue siendo del pulgar: `test/handRig.test.js` pide al menos 3 vértices con la mitad de su peso en cada dedo.
4. Deja los 4 huesos que más pesan, normalizados.

### Por qué la franja no es más corta

El video muestra una franja muy corta, y la primera corrección lo intentó: de 3 cm antes a 1 cm después. Al doblar mucho la mano en el juego (cuerpo a tierra, curarse, esprint), los triángulos de esa franja se estiraban. En `test/skinStretch.test.js` la Ejecutiva pasó de 29 a 48 láminas (triángulos que crecen más de 5 cm y más de 2,2 veces), con límite 35. Con la rampa actual queda en 32 y el Guerrillero sigue en 32.

| Rampa (antes / después de la muñeca) | Piso de los dedos | Láminas de la Ejecutiva | Pulgar izquierdo |
|---|---|---|---|
| sin corregir | | 29 | 6 vértices |
| 3 / 1 cm | sin piso | 48 | |
| 4,5 / 5 cm | sin piso | 31 | 0 o 1 vértice (falla `handRig`) |
| 4,5 / 5 cm | no se tocan | 38 | 6 |
| 4,5 / 5 cm | 0,53 | 35 | 6 |
| 6,5 / 6 cm | no se tocan | 35 | 6 |
| **6,5 / 6 cm** | **0,53** | **32** | **6** |

Tras corregir un cuerpo, corre las pruebas de la piel: si la franja lo estira demasiado, ese cuerpo no se corrige así.

### Excepciones

Los cuerpos que no admiten la corrección van en `WRIST_EXCEPTIONS` (`tools/lib/wristWeights.mjs`), con la razón. `fix_munecas` no los toca, `medir_munecas` los marca y la prueba los salta.

Hoy solo está la **Novia**. Su antebrazo va dentro de la manga acampanada, y la manga está unida a la mano. Quitarle a la manga el peso de la mano la estiraba al curarse y al correr: de 123 láminas a entre 244 y 313, según la variante probada (con y sin cortar la manga por su distancia al eje). Su antebrazo de goma no se ve, porque lo tapa la manga, y la manga estirada sí se vería. Para arreglarla de verdad habría que repintar la manga a mano en Blender, separándola de la mano.

## Antes de terminar un cambio de pesos

```
node tools/medir_munecas.mjs
node --test test/munecas.test.js test/skinStretch.test.js test/skinSeams.test.js test/handRig.test.js
```

`munecas` falla si algún cuerpo, fuera de las excepciones, pasa del límite. También comprueba con un brazo de prueba que la corrección lleve el peso al antebrazo, que los pesos sigan sumando 1 y que repetirla no cambie nada.

## Para personajes nuevos

Al pedir la imagen de origen a Meshy (o a quien la haga):

- **Nada en la muñeca:** ni reloj, ni pulsera, ni puño ancho, ni guante con caña. Es lo que confundió al rigging automático en el Guerrillero.
- **Mangas ceñidas** que terminen un poco antes de la muñeca. Una manga acampanada o que cuelgue alrededor de la mano va a necesitar pesos pintados a mano.
- **Manos separadas del cuerpo**, en pose A con espacio entre la mano y el muslo, palma abierta y dedos separados.

Después de `build_meshy_character.mjs` y `fix_skin_weights.mjs`:

1. `node tools/medir_munecas.mjs <id>`.
2. Si falla, `node tools/fix_munecas.mjs <id>` y las pruebas de la piel.
3. Si la piel se estira de más, repinta en Blender solo los grupos `<Lado>Hand` y `<Lado>ForeArm`, con una franja de unos 6 cm a cada lado de la muñeca. Pásalos al cuerpo con `node tools/blender/injertar_pesos.mjs <original.glb> <pintado.glb> <salida.glb> --grupos LeftHand,LeftForeArm`. Blender 4.5 no abre los `.glb` comprimidos: primero `node tools/blender/convertir.mjs abrir`.
4. `node tools/capturar_munecas.mjs --ids <id>,garra` para verlo junto al ejemplo limpio.
