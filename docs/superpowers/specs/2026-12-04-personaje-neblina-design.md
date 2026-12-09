# Personaje «Neblina» (Aiko Restrepo) — diseño corto

Aprobado por Dairo el 2026-12-04 («excelente, procede»).

## Intención
Un personaje jugable nuevo, original y de estilo anime, elegible en el selector de equipamiento de la sala como
La garra o el Bollo de yuca. Inspiración de estilo (cara anime, ojos grandes, colores limpios), sin copiar ningún
personaje existente (se descartó Hatsune Miku por ser un personaje protegido).

## Diseño del personaje
- Operadora colombo-japonesa adulta (~25 años), ropa de combate, nada sexualizado.
- Pelo largo negro azulado en una sola trenza gruesa con puntas verde menta (guiño a las palmas de cera del Cocora).
- Cara estilo anime, ojos grandes ámbar.
- Chaqueta bomber corta verde oliva con parche de palma en el hombro, chaleco táctico ligero, pantalón cargo
  ajustado gris claro con rodilleras, botas negras, guantes sin dedos, auricular táctico en una oreja.
- Pantalón y no falda: el rigging automático pega o estira la falda con las piernas.

## Enfoques
1. **Imagen de referencia con Meshy → imagen a 3D con textura → rigging automático (elegido).** Permite revisar la
   imagen antes de gastar créditos en el 3D y da más control del estilo.
2. Texto a 3D directo: más barato en pasos, pero mucho menos control del estilo anime y de la pose A.
3. Dibujo propio de Dairo: no lo hay.

## Cómo
- Referencia de cuerpo entero en **pose A**, de frente, fondo liso.
- Modelo 3D con textura, rigging de Meshy (mismo esqueleto de 24 huesos que el soldado) → hereda todas las animaciones
  del juego (clipRetarget). Sin animaciones de Meshy.
- `tools/build_meshy_character.mjs <rigged.glb> client/assets/models/characters/character_neblina.glb`.
- Registro: `shared/loadout.js` (id `neblina`, etiqueta «Neblina», pista «Operadora anime, trenza menta»),
  `client/js/player/soldierAvatar.js` (archivo + índice), `client/js/ui/loadoutPicker.js` (icono),
  `tools/add_finger_bones.mjs` y tests (`test/loadout.test.js`, `test/handRig.test.js`).

## Decisiones mías (corregibles)
- `bots: false`, como los demás personajes con nombre propio (sin copias suyas en la partida).
- Icono del selector: 🌫️.
- Se muestra la imagen de referencia a Dairo antes del 3D, y el costo en créditos antes de cada paso de pago.

## Primera persona con el cuerpo del personaje (pedido de Dairo, 2026-12-04)

> **Actualización 2026-12-09:** el merge de origin/main (PR #14, armas CC0) trajo su propio sistema: brazos de los
> packs (`fpArms.js`, `fpPackRig.js`) recoloreados con la ropa de cada personaje (`client/js/player/fpArmsOutfit.js`,
> `setArmsOutfit` en `controller.spawnAvatar`). Sustituye al cambio de abajo, que se retiró en el merge. Para Neblina:
> añadir su entrada en `OUTFITS` de `fpArmsOutfit.js` con `tools/build_fp_outfits.mjs characters` (y su variante en
> `characterModels.js`).
Hoy los brazos de primera persona salen SIEMPRE del soldado base (`createFirstPersonArms` usa `_template`), así que
con cualquier personaje (Neblina, La garra, el Bollo, Petro…) se ven mangas y manos del militar. Cambio:
- `createFirstPersonArms({ character, colorIdx })` toma la plantilla de `soldierTemplateFor(colorIdx, character)`: sus
  brazos (mangas, piel o guantes), su pose de apuntado y su calibración de manos (mountPos/palmL/fistR/rel) — así el
  arma queda en SU mano y el agarre es el suyo.
- El viewmodel reconstruye los brazos al aparecer el jugador local (`spawnAvatar`) solo si cambió el personaje o el
  color; si la variante aún no cargó, usa la del soldado base y se reconstruye al cargar.
- El tinte del color del jugador solo se aplica a los uniformes del Ejército ('auto' y los tres uniformes), no a los
  personajes con ropa propia.
- Tercera persona ya usa el cuerpo de cada personaje (clips adaptados y montaje del arma por cuerpo); no cambia.
- Arreglo general: aplica a todos los personajes, no solo a Neblina, y no depende de los créditos de Meshy.

## No objetivos
Animaciones propias, voces, habilidades especiales o diferencias de jugabilidad: es solo apariencia.
