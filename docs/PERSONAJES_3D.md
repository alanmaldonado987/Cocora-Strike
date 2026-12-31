# Cómo se construye un personaje 3D

Guía para agregar un personaje jugable. Sigue el camino de los que ya funcionan bien (El Vago, la Exploradora, la Operadora): **imagen → modelo 3D con Meshy → menos triángulos → esqueleto de Meshy → herramientas del proyecto → registro en el juego**.

Todo se hace con la CLI de Meshy (`meshy`, con `--format json --no-update-check`). Los archivos de trabajo van en `meshy_output/personaje-<id>/`, que no está en git. Al juego solo llega el `.glb` final.

## Lo que el juego necesita del modelo

El juego no anima cada personaje por separado: toma las animaciones del soldado y las adapta a cualquier cuerpo con el **esqueleto de 24 huesos de Meshy** (`Hips`, `Spine02`, `Spine01`, `Spine`, `neck`, `Head`, `head_end`, y brazos y piernas `Left…`/`Right…`). Por eso el modelo debe cumplir:

- **Humanoide adulto, de pie, en pose A** (brazos abiertos unos 45°, piernas un poco separadas), de frente y en cuerpo entero.
- **Manos abiertas, con los dedos separados**: el juego les añade huesos de dedos para agarrar armas.
- **Sin objetos en las manos ni pegados al cuerpo** (balón, arma, bolso grande): el rigging los confunde con el cuerpo.
- **Sin poses de acción**. El Pibe salió de un modelo pateando un balón y quedó con la pierna metida en el balón y deforme: no hubo forma de arreglarlo bien.
- Ropa que no tape las articulaciones: faldas largas, capas y mangas muy anchas dan trabajo extra.
- Unos **25 000 triángulos** y una sola textura de color.

## Pasos

### 1. Imagen de referencia

Si no hay una foto que cumpla lo de arriba, genérala con Meshy (`text-to-image` o `image-to-image`). La descripción debe incluir siempre: *«full body, front view, A-pose, arms slightly away from body, open hands, neutral standing, plain light gray background, no props»*, además del aspecto del personaje (pelo, ropa, colores, accesorios).

Revisa la imagen antes de seguir: es lo que define si el resto sale bien.

### 2. Modelo 3D con textura

`image-to-3d` con textura, desde la imagen aprobada. Descarga el `.glb` a `meshy_output/personaje-<id>/model.glb`.

### 3. Bajar a 25 000 triángulos

```powershell
node tools/simplify_character.mjs meshy_output/personaje-<id>/model.glb meshy_output/personaje-<id>/simplified.glb 25000
```

Quita los mapas que el juego no usa (normales, metal, brillo) y reduce la malla.

### 4. Esqueleto (rigging de Meshy)

```powershell
meshy rigging create --model-url meshy_output/personaje-<id>/simplified.glb --height-meters 1.75 -o meshy_output/personaje-<id>/rigged.glb --format json --no-update-check
```

Abre el resultado y comprueba que los huesos caen dentro del cuerpo: rodillas en las rodillas, codos en los codos, y que nada (pelo, ropa) se mueve con el hueso equivocado.

### 5. Dejarlo como los demás cuerpos

```powershell
node tools/build_meshy_character.mjs meshy_output/personaje-<id>/rigged.glb client/assets/models/characters/character_<id>.glb
```

Pasa la textura a JPEG de 1024 px, quita las animaciones de Meshy, añade los huesos de los dedos, despega las manos de las piernas y la ropa de los brazos, y comprime. Opciones:

- `--sin-dedos`: manos de muy pocos vértices que se pliegan al cerrarlas (La Garra).
- `--mangas-anchas`: mangas que cuelgan lejos del brazo (La Novia).
- `--sin-separar`: no toca los pesos de la piel (solo si ya vienen bien).

### 6. Registrarlo en el juego

1. `client/js/player/characterModels.js`: añade `{ id, file: 'characters/character_<id>.glb' }` **al final** de `CHARACTER_VARIANTS` (el orden es el índice de carga; no lo cambies).
2. `shared/loadout.js`: añade `{ id, label, hint, bots: false }` a la lista del selector. `bots: false` evita que los bots salgan con su cara.
3. `test/handRig.test.js`: añade el archivo a `FILES`.
4. `node tools/rust/hornearReglas.mjs` y volver a compilar el servidor (`npm run compilar:servidor`, con el servidor detenido): el servidor guarda la lista de ids válidos (`PERSONAJES` en `rust/cocora-rules/src/datos.rs`) y a quien elija uno que no esté le pone un soldado en la partida, aunque en el selector y en Práctica se vea bien.

`rigProfile.js` detecta solo los huesos, los dedos, la pose y la altura de la cadera. No hace falta nada más para que camine, dispare, nade o baile.

### 7. Reparar la piel

```powershell
node tools/fix_skin_weights.mjs <id>
```

Evita que la malla se estire en láminas al correr, bailar o nadar. Si el cuerpo ya tiene buenos pesos o la ropa es especial, ponle opciones en `REPAIR_OPTIONS` de ese mismo archivo (`anatomy: false`, `skirt`, `wideSleeves`, `cloth`).

### 8. Brazos en primera persona

```powershell
node tools/build_fp_outfits.mjs characters
```

Imprime el color de la manga y la piel del personaje y guarda la muestra de tela en `client/assets/models/fp/outfit/<id>.jpg`. Copia sus valores a `OUTFITS` en `client/js/player/fpArmsOutfit.js`: así los brazos de primera persona llevan su ropa.

### 9. Revisar

- Pruebas: `skinStretch` (añade su límite en `test/skinStretch.test.js`), `handRig`, `itemClip`, `loadout`, `emotePorro` y `rigProfile`.
- Fotos en todas las posturas (de pie, corriendo, agachado, nadando, bailando, con armas): `node tools/fp_shots.mjs <carpeta> <trabajos.json>`, con `character: '<id>'` en cada trabajo.
- En el juego: elígelo en la sala y entra a Práctica.

## Problemas típicos

| Se ve así | Causa | Arreglo |
|---|---|---|
| Pierna o brazo deforme, rodilla al revés | El modelo no estaba en pose A o tenía un objeto | Rehacer desde el paso 1 |
| Lámina de piel entre el brazo y el costado | Pesos de la axila mezclados | `fix_skin_weights` (paso 7) |
| Ropa o pelo suben con el brazo | El rigging los pegó al brazo | Paso 5 (lo despega) o ajustar `REPAIR_OPTIONS` |
| La espalda sube con el brazo y `fix_skin_weights` desmonta las manos | El modelo se aparejó encorvado, con los brazos hacia delante: los huesos no están en la carne | `anatomy: false, back: true` en `REPAIR_OPTIONS` (solo devuelve la espalda a la columna); lo demás, rehacer en pose A |
| Dedos que atraviesan el arma | Manos cerradas en el modelo original | Generar con manos abiertas |
| El porro no llega a la boca | La boca está más arriba o abajo de lo normal | Su altura en `MOUTH_UP_BY_FILE` de `client/js/player/tpSmoke.js` |
| Flota o se hunde | Altura de cadera rara | Lo resuelve `rigProfile.js`; revisa que el modelo tenga los pies planos |
| Trozos que flotan a un palmo de la cadera y la siguen (gotas de sangre, cadenas, jirones, un trozo de mano) | En la pose A colgaban de las manos, junto a las caderas, y el rigging automático los pesó a la cadera o a la pierna | `node tools/fix_loose_pieces.mjs <id>`: borra cada pieza pequeña que cuelga de la mano o del brazo pesada a otro hueso, las tiras y las astillas que se quedan atrás al animar (`--seco` solo informa). No la repeses al hueso de al lado: si está unida al cuerpo queda estirada entre los dos (pasó con la solapa del doctor y la correa del caminante) |

## Costo en Meshy (diciembre de 2026)

Imagen 4–9 créditos, modelo con textura 15–30 y esqueleto 5: entre **24 y 44 créditos** por personaje. Ver `meshy balance` antes de empezar.

## Zombis del Modo Zombie

Los cuerpos de los zombis no salen en el selector: van en `ZOMBIE_BODY_VARIANTS` (`client/js/player/characterModels.js`) y en `ZOMBIE_CONFIG.characters` (`shared/zombieMode.js`, que se hornea con `node tools/rust/hornearZombis.mjs`). Un zombi humanoide sigue los pasos 2 a 5 de arriba con `--sin-dedos` (nunca empuña un arma), y como no lleva arma ni habla, no necesita los pasos 7 a 9. Un modelo de la comunidad de Meshy sirve igual: `tools/simplify_character.mjs` lo baja a 25k triángulos y `meshy rigging create --model-url` le pone el esqueleto.

**Zombis de cuatro patas** (perros, criaturas): no usan el esqueleto del soldado. Se aparejan con `meshy rigging create --model-url <simplified.glb> --data '{"animation_type":"quadruped"}'` (si Meshy no reconoce las cuatro patas, falla y devuelve los créditos), se descargan el `rigged.glb` y los clips de andar y correr que trae el rigging (`walk.glb`, `run.glb`) y se piden en una sola tarea cuatro clips de la biblioteca de cuadrúpedos (`meshy animate create --rig-task-id … --action-ids 1251,1196,1250,1249`: quieto, zarpazo, muerte y alerta; 3 créditos cada uno) a `anim.glb`. La biblioteca no trae mordida y sus ataques ponen al animal en dos patas, así que el zarpazo se descarta y la dentellada la hace por código `zombieBeast.js` (adelanta y agacha el cuerpo e inclina `chest`, `neck1`, `neck2` y `head`). Esos clips de biblioteca traen la armadura girada 90° respecto a la del rigging: la herramienta lo detecta y corrige la raíz al copiarlos. Con esas cuatro piezas en `<carpeta>/<id>/`, `node tools/build_zombie_beasts.mjs <carpeta> --ids <id>` deja `client/assets/models/zombies/<id>_rig.glb`. Se registra en `ZOMBIE_BEASTS` (`shared/zombieMode.js`: escala del cuerpo que recibe los tiros y multiplicadores de rapidez, vida y golpe), en `COCORA_MODELS` de `cocoraAssets.js` (clave = id, `lazy: true`) y en `characters`; luego `hornearZombis.mjs` y recompilar. Lo dibuja `client/js/player/zombieBeast.js`. Para ver a todos los zombis con cada animación del juego (andar, correr, golpear, trepar, perder extremidades, morir), con el servidor arrancado: `http://localhost:3000/visor/zombis.html` (`client/visor/zombis.html`; `?todos` incluye los siete de antes).
