# Cambios de la rama que aún no están en main

Qué trae de nuevo la rama `feat/texturas-casas-ventanas-puertas-paracaidas` respecto a `main` (`4db17c5`, ya fusionado aquí). Revisado el 15 de diciembre de 2026.

Cómo está armado el proyecto y qué se afecta al tocar cada parte: [CLAUDE.md](CLAUDE.md).

**Estado:** todo lo de este archivo está en la rama `dev-dairo`, que contiene `main` hasta `1f82b98`. Lint, tipos y pruebas pasan.

La fusión trajo de `main` el combate por zonas del cuerpo, los abatidos en Equipos y el modo Resurgimiento (Pueblo atómico y Carguero). Cómo conviven con lo de esta rama:

- Un solo catálogo de mapas: ids en `shared/maps.js`, generadores en `shared/map/mapRegistry.js`.
- Battle Royale, Equipos y Práctica usan el mapa elegido en la sala; Resurgimiento usa su escenario sin cambiar esa elección (`lobbyChosenMapId`).
- El cuerpo por zonas respeta la cobertura (`coverBodyDrop` en `shared/hitbox.js`).
- El reloj de la zona empieza cuando todos aterrizan, también en el Malecón.

## Cinemáticas de carga sin bloqueo, intro del avión y extracción de ganadores (1 de enero de 2027)

Diseño en [docs/superpowers/specs/2027-01-01-cinematicas-design.md](docs/superpowers/specs/2027-01-01-cinematicas-design.md). Implementado en las tres fases sin tocar `shared/` ni `rust/cocora-sala/` (las 85 partidas congeladas siguen intactas).

- **Fase 1 — Infraestructura e intro 3D del avión:**
  - `client/js/ui/cinematicOverlay.js` (nuevo): barras letterbox, placa táctica, progreso y botón/tecla para saltar (`Espacio`/`Escape` en fase de captura, ocultando el HUD con `body.cinematic-on` sin tocar clases internas).
  - `client/js/player/planeIntroCinematic.js` (nuevo): secuencia de 4,2 s en el marco del avión (`ac130` o `ch47` con `world.getPlaneSmoothAnchor`): acercamiento exterior → recorrido por la rampa trasera hacia la cabina → empalme cúbico con `cabin_third`. Se dispara en `matchDrawable()` si `elapsed < 2 s` y se corta al instante al pulsar `Espacio`/`Escape` o al salir del avión.
  - Ajuste `cinematics: true` en `client/js/core/settings.js` y casilla en `client/js/ui/settingsMenu.js`. Flag `?sincinematicas` en URL y comando `cinematica <intro|extraccion|parar>` en `client/js/ui/consoleCommands.js`.
- **Fase 2 — Extracción 3D de ganadores en CH-47F Chinook:**
  - `client/js/world/extractionSpots.js` (nuevo, puro): elige el claro despejado más cercano al ganador (en tierra firme, fuera del agua y sin edificios/árboles) en los cinco mapas del catálogo (`cocora`, `malecon_rio`, `pueblo_atomico`, `carguero`, `castillo_san_felipe`).
  - `client/js/player/victoryCinematic.js` (nuevo): secuencia de 10,5 s al llegar `game_over` (dentro de la ventana de 30 s del servidor). Reutiliza el rig del CH-47F ya precalentado en `world.planeMesh` (`world.aircraftExternalControl = true` en `world.js`) para evitar compilaciones de shaders, crea de 1 a 4 avatares de los ganadores con sus skins y armas reales desde `matchRoster`, baja levantando polvo, abre la rampa para que embarquen y despega mientras entra `gameoverScreen` a los 9,2 s (o al pulsar «Ver resumen»). No corre en empate, derrota en Modo Zombie, Práctica ni si el jugador ya abandonó al lobby.
- **Fase 3 — Soporte de video sin bloqueo en cargas y servidor HTTP Range:**
  - `rust/cocora-server/src/archivos.rs`: tipos MIME `video/mp4` y `video/webm`, `Accept-Ranges: bytes` para video y respuestas `206 Partial Content` / `416 Range Not Satisfiable` (`parsear_rango`) manteniendo intacto el comportamiento actual de texto/CSS/GLB.
  - `client/index.html` y `client/js/ui/mapLoading.js`: `<video>` decodificado por hardware sobre las imágenes actuales (`splash*.jpg` y `.webp`), sin bloquear nunca el arranque ni la resolución de `mapLoading.show()`, respetando `cinematics`, `?sincinematicas` y `prefers-reduced-motion`, y liberando el decodificador al ocultarse.
  - `tools/capture_cinematics.mjs` (nuevo): graba `client/assets/video/boot.mp4` y `load_plane.mp4` directamente desde el motor con Playwright y `ffmpeg` (`+faststart`).
- **Pruebas:** nuevas `test/cinematics.test.js` y `test/extractionSpots.test.js` (los cinco mapas), más casos de video/Range en `rust/cocora-server/src/archivos.rs` y `test/rustServidorHttp.test.js`. Novedad agregada en `client/novedades.json` (`id: 31`).

## Carrera de armas: el arma que llevas y la siguiente (30 de diciembre de 2026)

- **Qué se ve:** arriba al centro, donde los otros modos tienen el marcador, un recuadro con esquinas cortadas y una franja amarilla: la silueta del arma propia, «Arma 8 / 17» y su nombre; a la derecha, más pequeña, «Siguiente» con su silueta y su nombre; debajo, una barra con un tramo por arma (el último, el machete, en dorado). En el último nivel todo se pone dorado y dice «Última arma · Una baja y ganas». Al subir de nivel la silueta nueva entra deslizándose y la franja destella.
- **Cómo:** solo cliente. El servidor ya mandaba `order` y `levels` en `GAME_STARTED` y en cada `gun_game_state` (tras cada baja). `gunGameLadderText` (`client/js/ui/gunGameText.js`) da los ids y los nombres, y `teamHud.js` lo pinta (`renderGunGameLadder`, al empezar y en `gunGameState`) con las siluetas del panel del arma (`WEAPON_SVG_PATHS` de `hud.js`; un arma nueva sin silueta sale como el machete). Estilos en `style.css` (`.tm-gg`) y `mobile.css`. En PC el fondo es transparente (el texto se lee por su sombra); en el celular, más tapado, porque la letra es menor. Mientras estás muerto se oculta (`tm-gg-dead`, en `update`): arriba va el aviso de espectador de `hud.js`, que ocupa el mismo sitio.
- Antes el modo no decía en qué arma ibas a propósito; ahora solo muestra la propia, no la de los demás.
- Prueba nueva en `gunGame`. Visto en el Pueblo atómico (1024 × 768 y en el móvil a 812 × 375): el recuadro coincide con el arma en la mano; la subida y el último nivel, simulando el aviso del servidor desde la consola, sin hacer las 17 bajas.
## La culata ya no se mete en el pecho (30 de diciembre de 2026)

Solo cliente, tercera persona. La guardia, el apuntado y el caminar ponen la muñeca igual para todos los cuerpos (`tpCarry.js`): con un pecho ancho, chaqueta, chaleco o ruana, el arma quedaba de 2 a 8 cm dentro del tronco (mediana según arma y postura), y en 17 de los 21 personajes casi siempre.

- **`client/js/player/tpChest.js` (nuevo):**
  - Al cargar cada cuerpo, mide el frente y la espalda de su tronco, ropa incluida y sin brazos, cabeza ni piernas. Es una rejilla de 2 cm en el espacio del hueso del pecho, así que sigue al tronco cuando se inclina o se agacha. Se rellenan los triángulos, no solo los vértices: en los cuerpos de 4 mil triángulos (el Paisa) la rejilla quedaba con huecos y ahí no se veía el pecho.
  - En cada pose (`pushWeaponOffChest`, paso 3 de `soldierAvatar.js`, antes del IK de la derecha), si alguno de los ~40 puntos de la silueta del arma queda dentro, adelanta la muñeca lo justo para dejar 8 mm de aire, con un tope de 16 cm.
  - Solo armas largas (`CHEST_WEAPONS`).
- **Resultado** (`node tools/medir_culata.mjs`, nuevo; 10 armas largas × guardia, apuntando y caminando × 21 personajes):
  - Puntos del arma dentro del tronco: de 85.678 a 25.470.
  - Con la M4, la AK y la escopeta casi desaparece. Paisa caminando con la M4: de 895 a 17 puntos. Comando apuntando: de 136 a 0. AK en guardia: de 2 a 11 personajes sin nada metido. Escopeta en guardia: de 1 a 13.
- **Lo que queda:** en los francotiradores, el fusil de ráfagas y la ametralladora, la punta de la culata larga sigue metida en la unión del hombro con el brazo, de 4 a 8 cm de mediana. En la guardia baja va bajo el brazo, y esa zona se mueve con el brazo: el perfil del pecho no la incluye.
- Visto en el visor con el Comando, de lado: la culata queda apoyada en la superficie de la chaqueta en vez de hundida, con los brazos algo más adelante. `?sinpecho` en la URL apaga la corrección para comparar.
- Prueba nueva: `culataPecho`. Pasan, además, `skinStretch` (los 21), `recargaCargador`, `empunaduras`, `tpSupport`, `tpCarry`, `soldierClips`, `avatarMatrices`, `avatarWarmPlan`, `gpuWarmUp`, `handRig`, `origenDisparo`, `hitbox`, `emoteCull`, `animLod`, `avatarCulling`, `rigRegistry`, `paracaidasPoses`, `weaponAnchors`, `armasNuevas`, `tpWeaponMerge`, `huesosTorsion`, `muertes`, `saltoFases`, `parkourClips` y `swimAnim`, además del lint y los tipos. No lo probé en una partida.
- **`npm run check` completo** (con todo lo de la plantilla, la recarga, los dedos y la culata):
  - Lint sin errores; los 8 avisos son de archivos de otros chats.
  - Tipos bien.
  - Pruebas: 2.418 de 2.421, con 1 saltada.
  - `emotesCoexistencia` buscaba en el código la expresión vieja del agarre de la derecha; se ajustó a la nueva, que hace lo mismo (pinza con el porro y, si no, `handleGripFor`).
  - `botsMalecon` (un bot se mete al río y nada unos 4 s) falla a ratos con y sin estos cambios: quitando la línea del Comando falló 3 de 4 veces y con ella 3 de 4. Es la intermitencia que ya se anota en `CLAUDE.md`.

## Dedos de la derecha en la empuñadura de cada arma (30 de diciembre de 2026)

Solo cliente, tercera persona. Antes la mano derecha cerraba igual en todas las armas (agarre `handle`) y las yemas quedaban a 1,5–2,5 cm de la empuñadura en la M4, la AK, la MP5 y la escopeta de tambor.

- **Qué se mide:** los dedos que se ven son la mano de cinco dedos de `handModel.js`; la manopla del cuerpo va encogida. `tools/medir_empunaduras.mjs` (nuevo) prueba cierres con el mismo `applyHandGrip` del juego y elige el que deja más pegadas a la empuñadura las yemas de medio, anular y meñique (el índice sigue en el gatillo) y la del pulgar. Contar cualquier punto de la piel no sirve: la base de los dedos siempre roza el arma. Mediana de los 20 personajes con dedos.
- **Cierre por arma:** `HANDLE_GRIPS` en `handGrip.js`, usado por `soldierAvatar.js` con `handleGripFor`. Un arma sin entrada usa `handle`. La primera persona no cambia.
- **Arma corrida en el puño:** en M4, AK y MP5 ningún cierre bastaba, porque la empuñadura quedaba fuera del puño: 2 cm por delante de las yemas en la M4 y la AK, 1,2 cm de lado en la MP5. Se corrigió su `hand` en `cocoraAssets.js`, que ahora acepta un tercer valor para el lado. El arma no se mete más en el pecho por eso: medido en guardia y apuntando con el soldado base, el Comando y la Exploradora, igual que antes salvo un punto del Comando con la M4 en guardia (2,3 → 4,1 cm).
- **Resultado** (mediana de las yemas a la empuñadura): MP5 2,0 → 0,5 cm; AK 2,3 → 0,5; M4 2,3 → 0,9; escopeta de tambor 2,5 → 1,3; francotirador 0,6 → 0,4; recortada 1,3 → 0,5; fusil de infantería 1,2 → 0,5. La pistola y el revólver ya estaban bien (0,8 y 0,3). Visto de cerca en el visor con la M4, la AK, la MP5 y la pistola.
- La M4 es la que menos cierra (0,9–1,2 cm): su empuñadura va inclinada. El pulgar no mejora tanto: en varias armas su yema queda más cerca con la mano poco cerrada, así que su valor es solo la mediana.
- `soldierAvatar.js` expone `handRigs` para las herramientas, como `footIK` y `animGraph`.
- Prueba nueva: `empunaduras`. Pasan, además, `recargaCargador`, `tpSupport`, `tpCarry`, `weaponAnchors`, `viewmodelPose`, `viewmodelMuzzle`, `viewmodelVisible`, `viewmodelInteract`, `viewmodelBuildQueue`, `fpGripPoses`, `fpArmsOutfit`, `handRig`, `hitbox`, `origenDisparo`, `armasNuevas`, `armasMirasBalistica`, `actionParts`, `tpWeaponMerge`, `soldierClips`, `avatarMatrices` y `avatarWarmPlan`, y el lint de los archivos tocados.

## Recarga en tercera persona: la mano coge el cargador (30 de diciembre de 2026)

Solo cliente. Al recargar en tercera persona, la mano izquierda quedaba abierta debajo del arma. Antes se hizo una auditoría de las 18 armas; aquí se arreglan las cuatro clásicas y, de paso, el agarre de las seis nuevas.

- **Causas encontradas:**
  - El brocal de la Makarov, la MP5, la M4 y la AK era una fórmula, no una medida.
  - El IK llevaba la muñeca, no la palma, al cargador.
  - La mano dejaba de orientarse y quedaba con el agarre `relaxed`, abierta.
  - El cargador de esas cuatro, aunque viene aparte en su `.glb`, iba fundido con el arma y no se movía.
- **Puntos medidos** en el nodo `magazine` de cada `.glb` (`MAG_POINTS` de `reloadMotion.js`): la palma va bajo la base del cargador. También la manija o la corredera de cada una: la M4 la T de atrás, la AK la manija derecha, la MP5 la palanca del tubo y la Makarov la corredera.
- **Palma y mano cerrada** en las diez armas con cargador de verdad (`PALM_RELOAD_WEAPONS`): la palma, no la muñeca, va al cargador; la mano sigue orientada como en el guardamanos; y se cierra sobre el cargador (`cup`) y luego sobre la manija (`pinch`), con `reloadHandGrip`.
- **Cargador que se mueve en las cuatro, sin una malla más por soldado:** fuera de la recarga siguen fundidas con su cargador, en la mano y colgadas, como antes. `mergeHeldWeapon` les arma además una versión sin cargador, compartida y oculta, y `looseMagazine` la cambia solo mientras se recarga en la mano. Al cambiar de arma a media recarga, la anterior vuelve a la de siempre. El cargador de la MP5 ya era una pieza aparte (su propio material). Corredera y manija no se mueven con el disparo: eso sigue siendo de `MOVING_PART_WEAPONS`.
- La malla fundida ya no puede llamarse `magazine`: en la Makarov tomaba ese nombre de su primera pieza y `magazinePart` podía coger la malla entera en lugar del cargador.
- **Medido:** la palma queda a 0–3 cm del cargador al cogerlo y al sacarlo, con el Comando y el soldado base. Antes, el centro del cargador quedaba a 16–19 cm de la palma. Visto en el visor con las cuatro (el visor tiene ahora «Recargar AK-47», «Recargar MP5» y «Recargar pistola»). Prueba nueva: `recargaCargador`.
- Pasan `recargaCargador`, `tpWeaponMerge`, `reloadPlan`, `armasMirasBalistica`, `soldierClips`, `avatarMatrices`, `avatarWarmPlan`, `gpuWarmUp`, `emoteCull`, `animLod`, `avatarCulling`, `handRig`, `tpCarry`, `tpSupport`, `actionParts` y `armasNuevas`, además del lint de los archivos tocados y `npm run typecheck`. No lo vi en una partida con otros jugadores. La primera persona no cambia: esas cuatro usan sus paquetes con recarga animada.
- **Pendiente de la auditoría:**
  - AWM, revólver y M2: separar en Blender el cargador o el tambor.
  - M249: la caja va de lado y necesita sus propias fases.
  - Escopeta y recortada: falta el cartucho en la mano en tercera persona.
  - ~~Dedos de la derecha~~: hecho (ver «Dedos de la derecha en la empuñadura de cada arma»).
  - ~~Culata en el pecho~~: hecho en las armas largas (ver «La culata ya no se mete en el pecho»); queda la unión del hombro con el brazo en las de culata larga.

## El Comando: la plantilla entra al selector (30 de diciembre de 2026)

Personaje 21 en Equipamiento: **El Comando** (`comando`), chaqueta táctica oliva sobre traje de licra. Es la plantilla modular de abajo: cuerpo cerrado y chaqueta como malla aparte, con huesos de torsión. Como los demás de Meshy, `bots: false`.

- Modelo en `client/assets/models/characters/character_comando.glb` (568 KB). Línea en `characterModels.js` y `shared/loadout.js`. En `rigRegistry.js`, el ajuste del machete (`beltSlope 0.04`, `beltMaxOut 0.14`), sin `reachScale`.
- **Armadura en centímetros:** el rigging v2 de Meshy la da en metros, y el juego mide la empuñadura en el espacio del hueso con la escala de los demás (la prueba `rigRegistry` lo detectó: empuñadura en 0,1 en vez de ~11). `build_meshy_character.mjs` la pasa a centímetros bajo un nodo a ×0,01 (`armatureToCentimetres`), sin mover nada en el mundo: las medidas extremas dieron lo mismo antes y después.
- **Primera persona:** manga oliva de la chaqueta, el puño negro de la licra asomando en la muñeca y manos al aire (`OUTFITS.comando` en `fpArmsOutfit.js`, muestra `fp/outfit/comando.jpg`). `tools/build_fp_outfits.mjs` toma la manga del material de la prenda (`SLEEVE_MATERIAL`) y la piel del cuerpo. Tiene `--ids` para no reescribir las muestras de los demás. Además fallaba en esta carpeta por el espacio del nombre (`Gemini%20Carbon`): ahora usa `fileURLToPath`.
- **Piel:** 13,1 cm y 96 láminas en `skinStretch`, sobre el límite común (12 y 40). Tiene su propio límite en la prueba (14 y 105). `fix_skin_weights.mjs` no se aplicó porque corta axilas e ingles (el cuerpo de la plantilla va cerrado), deja la chaqueta con los pesos viejos y subía el peor caso a 16 cm.
- Probado en partida (Práctica, servidor de prueba en el 3191): retrato del selector, lobby, avión, caída libre, aterrizaje, caminar, correr y nadar en tercera persona, y brazos en primera persona. Sin errores en la consola. No lo probé con otros jugadores ni de noche.
- Pasan `skinStretch` (del Comando), `rigRegistry`, `handRig` (con su archivo agregado), `loadout`, `fpArmsOutfit`, `emotePorro`, `hitbox`, `itemClip`, `munecas`, `skinSeams`, `rigProfile`, `characterRig`, `hostAndSkins`, `huesosTorsion`, `avatarWarmPlan`, `soldierClips`, `avatarMatrices` y `novedades`, además del lint y los tipos. No corrí `npm run check` completo.
- Novedad agregada a la entrada 7, que aún no está en GitHub. `CLAUDE.md` cuenta 21 personajes.

## Plantilla de personaje base: torsión, anillos y pesos (30 de diciembre de 2026)

El personaje modular de prueba (más abajo) pasa a ser la plantilla para los personajes nuevos. Flujo, medidas y lista de revisión en [docs/PLANTILLA_PERSONAJE_BASE.md](docs/PLANTILLA_PERSONAJE_BASE.md). Ningún personaje del juego cambia.

- **Huesos de torsión** (nuevo `client/js/player/twistBones.js`): `<Lado>ArmTwist` y `<Lado>ForeArmTwist`. Toman el 50 % del giro de la mano o deshacen el 50 % del giro del brazo. `soldierAvatar.js` los mueve después del IK (`poseWithTwist`) y solo en los cuerpos que los traen: los 20 de hoy no. Con la muñeca girada 90° el área aplastada pasó de 1,9 a 0 cm², y con el brazo girado 60°, de 25,8 a 4,1. Prueba `huesosTorsion`.
- **Anillos, suavizado y torsión sobre el cuerpo de Meshy** (nuevo `tools/lib/plantillaPesos.mjs`, lo llama `meshy_modular_fit.mjs` antes de copiar los pesos a la ropa).
  - Los codos pasaron de 2,3 a 4,3 anillos y las rodillas de 2,3 a 4,1. El cuerpo sigue cerrado y quedó en 12.394 triángulos.
  - Pesos suavizados poco en codos y rodillas y mucho en hombros, cuello y cadera.
  - La torsión del hombro no toma la piel del tronco. En la primera versión la tomaba, y apuntar estiraba medio centímetro más.
- **Medida nueva:** `node tools/medir_plantilla.mjs <glb> [--dqs]`. Nueve poses extremas: estiramiento, área aplastada, ropa dentro del cuerpo y anillos. `--dqs` mide la piel por cuaterniones duales (*Preserve Volume*), que bajaría el pellizco del codo de 81 a 23 cm². El juego no la tiene: three.js solo trae piel lineal, y llevarla exige un sombreador propio, que se deja para después.
- **Posturas del juego, de la v1 a la plantilla:** ninguna empeora y 16 mejoran (agachado 8,4 → 6,4 cm, recargar 6,6 → 4,9, pistola 9,1 → 7,5). Las láminas pasan de 112 a 126, todas en los brazos. El peor caso sigue siendo trepar (15,7 cm).
- **Machete:** con la chaqueta, la hoja bajaba en diagonal apartándose del muslo. La plantilla necesitará `holster: { beltSlope: 0.04, beltMaxOut: 0.14 }` en `rigRegistry.js` al entrar al juego (probado en el visor; la entrada no se agregó).
- `skinStretch.mjs` cuenta los huesos de torsión como brazo (antes los contaba como tronco).
- El visor de prueba suma las 9 poses extremas y lee `rig_override.json` en lugar del ajuste de la Operadora.
- Pasan `huesosTorsion`, `rigProfile`, `avatarMatrices`, `soldierClips` y `skinStretch`, además del lint de los archivos tocados y `npm run typecheck`. No corrí `npm run check` completo y no lo vi en partida.
- **Pendiente:** piel por cuaterniones duales en el juego, separar otras prendas que no sean una chaqueta, meter la plantilla al selector y revisar el borde de silueta con dos mallas.

## Pesos de la muñeca de los personajes (30 de diciembre de 2026)

Solo los modelos de dos personajes y herramientas. En tres cuerpos el peso de la mano subía por el antebrazo, y al doblar la mano se doblaba medio antebrazo, como de goma: la Ejecutiva (por dentro de la manga), el brazo izquierdo del Guerrillero (el del reloj: el rigging automático se confundió con él) y la Novia (toda la manga). Los otros 17 cortan en la muñeca.

- `tools/lib/wristWeights.mjs` (nuevo) mide en la pose de enlace hasta dónde llega el peso de la mano antes de la muñeca. Límite: el 10 % a 5 cm como mucho y el 50 % a 1,5 cm. Comandos: `tools/medir_munecas.mjs` y `tools/fix_munecas.mjs`; prueba `munecas`.
- **Corrección:** el peso de la mano se limita a una rampa suave que va de 6,5 cm antes de la muñeca a 6 cm después, y lo que sobra va al antebrazo: primero del hueso de la mano y luego de los dedos, sin bajarlos de 0,53 (el pulgar izquierdo de la Ejecutiva nace en la muñeca y `handRig` exige que siga siendo del pulgar). Con una franja más corta, de 3 cm antes y 1 después, la piel se estiraba al doblar mucho la mano: en la Ejecutiva, de 29 a 48 láminas en `skinStretch`.
- Ejecutiva, los dos brazos: el 10 % pasó de 9,4 y 6,6 cm a 4 y 4,2 cm. Láminas: de 29 a 32 (límite 35). Guerrillero, brazo izquierdo: de 12,4 a 4 cm; sus láminas siguen en 32.
- **La Novia queda como estaba** (`WRIST_EXCEPTIONS`). Su antebrazo va dentro de la manga acampanada, unida a la mano: quitarle a la manga el peso de la mano la estiraba al curarse y al correr (de 123 a entre 244 y 313 láminas). Su antebrazo de goma no se ve.
- Revisado con capturas de la muñeca doblada y el mapa de pesos (las imágenes quedaron en `capturas/munecas/`, fuera de git). En las posturas probadas la diferencia es pequeña: el antebrazo se curva menos cerca de la muñeca. Pasan `munecas`, `skinStretch`, `skinSeams`, `handRig`, `rigRegistry`, `hostAndSkins` y `characterRig`. No lo vi jugando.
- **Para personajes nuevos:** pedir la imagen sin nada en la muñeca (reloj, pulsera, puño ancho, guante con caña), con las mangas ceñidas que terminen antes de la muñeca y las manos separadas del cuerpo. Después de `build_meshy_character.mjs` y `fix_skin_weights.mjs`, correr `medir_munecas`. Los 20 cuerpos no tienen hueso de giro del antebrazo, así que girar mucho la mano les aplana la muñeca a todos (la plantilla nueva sí lo trae).
- **Guía:** [docs/PESOS_MUNECA.md](docs/PESOS_MUNECA.md) explica qué son los pesos, las medidas de los 20, cómo funciona la corrección y por qué la franja tiene ese ancho (tabla de variantes probadas), la excepción de la Novia y los pasos para un personaje nuevo.
- **Imágenes:** `node tools/capturar_munecas.mjs [--ids …] [--glb <carpeta>]` (nuevo, con `tools/capturar_munecas.html`). Por cada personaje dibuja el mapa de pesos de la mano como en Blender y la muñeca doblada y girada; con `--glb` compara otros `.glb` sin tocar los del juego. Levanta su propio servidor en el 3191 con cuentas temporales.
- En cuerpos con hueso de giro (`ForeArmTwist`, de la plantilla), lo que se le quita a la mano va a ese hueso. `character_modular.glb` de la plantilla mide 3,3 y 3,6 cm: dentro del límite. Un GLB sin `head_end` se mide con la altura de la malla.

## Prueba: personaje modular con la API v2 de Meshy (30 de diciembre de 2026)

Prueba aparte, fuera del juego: no toca ninguno de los 20 personajes. Un personaje nuevo con el cuerpo base y la chaqueta como dos mallas que comparten el esqueleto.

- La API de Meshy no separa la ropa del cuerpo: no hay endpoint para eso (Auto Split es para impresión y devuelve una sola malla). Se generan las dos versiones desde la misma imagen: `text-to-image` en pose A con traje ceñido, `image-to-image` que solo le pone la chaqueta, `image-to-3d` de cada una (meshy-7.5, 12.000 y 20.000 triángulos) y `rigging` v2 del cuerpo (plantilla `mixamo`, 1,75 m). Gastó 86 créditos; quedan unos 940.
- `tools/meshy_modular_fit.mjs` alinea el vestido sobre el cuerpo con piernas y cabeza (2,6 mm de error medio), toma como chaqueta las caras de color oliva sobre el tronco, los brazos y la cadera, las separa 15 mm del cuerpo y les copia los pesos del cuerpo (suavizados en las mangas).
- Resultado en `tools/_tmp_meshy_test/personaje_modular.glb` (fuera de git, 1,3 MB): cuerpo de 12.000 triángulos, cerrado y de una cara; chaqueta de 8.575, de dos caras. En reposo ninguna parte de la chaqueta queda a menos de 15 mm del cuerpo. Al caminar y correr con los clips de Meshy, hasta 26 vértices entran en el cuerpo en algún cuadro, casi todos en el pliegue del codo. En las capturas no se ve.
- Para usarlo en el juego falta: agregarlo a `characterModels.js` y al selector, medir el estiramiento con `skinStretch` y decidir si el borde de silueta y la ropa de primera persona (`fpArmsOutfit.js`) deben tratar la chaqueta aparte.
- Pasos: `node --env-file=.env tools/meshy_modular.mjs tools/_tmp_meshy_test` y `node tools/meshy_modular_fit.mjs tools/_tmp_meshy_test`. La clave nueva está en `.env` (`MESHY_API_KEY`, ignorado por git).
- Versión del juego: `node tools/build_meshy_character.mjs tools/_tmp_meshy_test/personaje_modular.glb tools/_tmp_meshy_test/character_modular.glb --sin-separar` (nombres de huesos del juego, dedos, meshopt; 557 KB). `build_meshy_character` ya sirve con dos mallas y un esqueleto. Con `--sin-separar` porque los despegues de pesos, aplicados a cada malla por separado, harían que cuerpo y chaqueta se doblaran distinto.
- Visor con el avatar del juego y todos sus movimientos (33, de quieto a bailes y muertes): `node tools/_tmp_meshy_visor.mjs` y abrir `http://localhost:3197/__modular.html`. Levanta un servidor del juego en 3196 sin cuentas y, solo en esa página, sirve el personaje en lugar del `.glb` de la Operadora. Se vio bien en todo lo probado. Nadar sale en el aire porque el visor no tiene agua.

## Varias salas y arranque que no saca a nadie, portados de la rama de Node (30 de diciembre de 2026)

- Cada sala es una partida aparte: su hilo y su espacio de Socket.IO (la 1 en `/`, las demás en `/sN`). El botón «Salas» lista las del servidor, deja pasar a otra o abrir una nueva (hasta `MAX_ROOMS`, 4 por defecto, 12 como tope) y a quien entra a una en partida le ofrece las que esperan. La sala va en la dirección (`?sala=N`). Rutas: `GET` y `POST /api/rooms`; `/api/next-seed` acepta `?sala=N`. Código: `rust/cocora-server/src/salas.rs`.
- Las salas 2 en adelante juegan solo por WebSocket: el canal UDP, la grabación y el panel `/admin` son de la sala 1.
- `npm start` desde una terminal cierra un servidor viejo del juego que tenga el puerto y lo toma (`tools/lib/portTakeover.mjs`; `TOMAR_PUERTO=1` o `0` lo fuerza).
- `npm run dev` espera a que salga la última persona antes de reiniciar (Enter lo fuerza). `/health` dice `humans` y `rooms`.
- Pruebas: `eleccionSala`, `devServidor`, `tomarPuerto` y las de `salas.rs`.

## Huecos que dejaron los portes anteriores (30 de diciembre de 2026)

Un cruce archivo por archivo contra la rama de Node mostró cosas que habían quedado a medias:

- La multitud (`animLod.js`) no estaba conectada en `network.js`: desde el puesto 10 por cercanía los soldados ahora sí se animan a saltos, y desde el 12 van sin sombra y con la malla de nivel 1.
- Planeando contra un alero, el choque podía meter al jugador al otro lado del muro. Corregido en `playerController.js` y en `cocora-sim`.
- La tela del paracaídas vuelve a mecerse con el cuerpo.
- Castillo San Felipe: faltaban el modelo, las fotos, el horneado y el ajuste final del sombreado.
- Siete modelos de personajes, el visor de casas y las herramientas `capturar_casas`, `revisar_casa`, `medir_huecos` y `meshy_modular`.

## Modo Zombie: 16 cuerpos nuevos de la comunidad de Meshy, tres de cuatro patas (30 de diciembre de 2026)

Los zombis ya no son solo los siete de siempre: se reparten al azar entre 23 cuerpos (`ZOMBIE_CONFIG.characters`; eran 24 hasta que la bestia salió del reparto, ver la verificación final). Los 17 nuevos son modelos descargados de la comunidad de Meshy (`Modelos 3D/` no los tiene: los crudos de 50 a 155 MB quedaron en `meshy_output/zombis-comunidad/`, fuera de git; créditos en `client/assets/models/CREDITOS.md`).

- **14 de dos piernas** (`characters/character_zombi_<id>.glb`, ~0,6–1,6 MB cada uno): reducidos a 25k triángulos (`tools/simplify_character.mjs`), con el rigging humanoide de Meshy (5 créditos cada uno) y `tools/build_meshy_character.mjs --sin-dedos`. Van en `ZOMBIE_BODY_VARIANTS` y andan, trepan, pierden extremidades y mueren con los clips del soldado y la postura de `zombiePose.js`, como los siete de antes. Ids: `zombi_ejecutivo`, `zombi_terror`, `zombi_enfermera`, `zombi_errante`, `zombi_fauces`, `zombi_espectro`, `zombi_segador`, `zombi_doctor`, `zombi_caminante`, `zombi_desposada`, `zombi_policia`, `zombi_hongo`, `zombi_bestia`, `zombi_primero`.
- **3 bestias de cuatro patas** (`ZOMBIE_BEASTS` en `shared/zombieMode.js`: el perro `zombi_grimfang`, el acechador `zombi_acechador` y la criatura encorvada `zombi_criatura`): rigging de cuadrúpedo de Meshy (`animation_type: quadruped`) con sus clips de andar y correr, más cuatro de la biblioteca (lobo quieto y alerta, zarpazo de leopardo y muerte de lobo; 12 créditos por bestia). `tools/build_zombie_beasts.mjs` los une en `client/assets/models/zombies/<id>_rig.glb` (0,8–1,1 MB); el zarpazo del leopardo se descarta porque pone al perro en dos patas. Los clips de la biblioteca (`anim.glb`) vienen con la armadura girada 90° en X respecto a la del rigging: copiados tal cual, el animal quedaba erguido en quieto, alerta y muerte (y en cualquier ataque); la herramienta lo detecta (`armatureFix`) y pasa las claves del hueso raíz al marco del rigging. El cliente les crea el avatar del soldado como a todos (así la red, la interpolación y la limpieza no cambian), lo manda a la capa escondida y le cuelga el modelo con su mezclador (`client/js/player/zombieBeast.js`, desde `updateZombieAvatars`): quieto, andar, correr (también cayendo o trepando), ataque con cada `zombie_attack` y caída al morir. **La mordida.** La biblioteca de cuadrúpedos de Meshy no trae ninguna y todos sus ataques levantan al animal, así que no hay clip de ataque: con cada `zombie_attack`, `applyBite` (después del mezclador, sobre el clip que suene) adelanta el modelo 0,4 m, lo agacha 0,1 m e inclina pecho, cuello y cabeza hacia la presa (`chest`, `neck1`, `neck2`, `head`: 0,12, 0,25, 0,35 y 0,55 rad) durante 0,52 s, con el pico al 35 %; `findBiteBones` sondea el signo de cada hueso para que la cabeza baje. Medido en el perro: en el pico la cabeza baja 22 cm y avanza 32 cm, con el lomo horizontal. El salto del lobo (`Wolf-Jump-Start`, 1256; 9 créditos en total) se pidió y se descartó: la mordida por código basta y el animal no cambia de ritmo al atacar. Los modelos van con `lazy` en `cocoraAssets.js`: no se cargan al arrancar sino al empezar el modo, y ahí va su tamaño (`size`, lado mayor: el perro 1,7 m, los otros 1,9 m). Ojo al probarlos en el escaparate de la sala: es otro contexto WebGL y las texturas ya soltadas (`textureRelease.js`) salen blancas; en la partida se ven bien.
- **Servidor** (`BEASTS`, horneado por `tools/rust/hornearZombis.mjs`): una bestia recibe los tiros en el cuerpo de una persona a la escala de su alto (`hitScale`, el mismo `talla` del jefe en `combate.rs`: 0,8 el perro, 0,9 los otros), es más rápida (×1,35 / ×1,25 / ×1,2), tiene menos vida (×0,6 / ×0,8 / ×0,9), pega algo menos y no pierde extremidades (`Zombi::bestia`). Multiplicar por 1 no cambia bits: las 85 partidas congeladas siguen iguales. Prueba: `las_bestias_nacen_a_su_talla_con_su_vida_y_no_pierden_extremidades`.
- El rastrero (`The Mawcrawler`, una boca con patas) no se pudo aparejar como cuadrúpedo (Meshy lo rechazó y devolvió los créditos): queda fuera. Los modelos de la comunidad venían sin huesos y con texturas de hasta 8K; el que trae factor emisivo en 1 salía blanco al quitarle la textura emisiva: `simplify_character.mjs` ahora lo pone en 0.
- **Visor de animaciones** (`client/visor/zombis.html`; con el servidor arrancado, `http://localhost:3000/visor/zombis.html`, y con `?todos` también los siete zombis de antes): los 17 cuerpos nuevos en una rejilla, con la misma cadena que `updateZombieAvatars` (el avatar del soldado con `applyZombiePose`, o la bestia con `updateZombieBeast`) y botones para cada cosa que hacen en el juego: quieto, caminar, correr, golpe o mordida (también corriendo), trepar, saltar un obstáculo, caer, el lanzamiento del jefe, sin un brazo, sin brazos, sin una pierna, sin piernas (arrastrándose) y morir. «Todas seguidas» las recorre, se puede ver uno solo y la cámara orbita. Luz neutra: juzga la animación, no la imagen del juego.
- **Revisión de los 17, uno por uno** (misma tarde). Fichas con `tools/capture_zombis.mjs` (una por zombi: quieto, caminar, correr, golpe, trepar y morir, de frente, lado y espalda, con una regla de 1,744 m al lado; el visor tiene para eso un modo manual, `__visor.setManual`, `advance`, `show`, `ruler`, y las fichas se arman con `sharp`), repartidas entre cuatro agentes revisores. Lo que encontraron, y qué se hizo:
  - **Trozos que flotaban a un palmo de la cadera en 12 de los 14 bípedos** (gotas y hilos de sangre, cadenas, jirones, un trozo de mano en el policía, una mano con garras en la bestia): en la pose A del original colgaban de las manos, junto a las caderas, y el rigging automático de Meshy los pesó a la cadera o a la pierna; al levantar los brazos se quedaban atrás y en el cadáver quedaban en el aire. Casi nunca son islas (van unidas al cuerpo por hilos finos; la malla de Meshy es una sola pieza): la herramienta nueva `tools/fix_loose_pieces.mjs` parte la malla en piezas conexas de un mismo hueso dominante y **borra** la pieza pequeña (≤ 400 triángulos) que está rodeada de carne de la mano o del antebrazo y no de la suya, la pieza de la mitad de abajo del cuerpo rodeada de brazo (la cadena de las fauces, pesada a la cadera y unida a la manga), la tira rodeada de carne de un hueso que no es vecino suyo en el esqueleto, y la isla geométrica cuyo hueso no es vecino de ninguno de los que toca (una astilla pesada a la cadera y pegada a la mano: en reposo no flota, se queda atrás al animar). **Nunca repesa:** el primer intento pasaba la pieza al hueso de la carne que la rodeaba y dejó una correa estirada de la cadera a la muñeca en el caminante y la solapa de la bata rígida en el doctor (piezas unidas al cuerpo que ahora tiraban de dos huesos lejanos), y la gota de la enfermera repesada a la mano era una vara: los revisores lo cazaron y se rehízo todo desde el respaldo con la regla de solo borrar. Con `--islas`, las islas pegadas al cuerpo pasan al hueso más cercano cuando el suyo queda lejos: en el acechador los espolones del talón iban en la clavícula y al morir se iban con ella. Pasada sobre los 14 cuerpos y las 3 bestias; los originales de antes quedaron en `meshy_output/zombis-comunidad/respaldo_v1/` (fuera de git). Las posiciones de un GLB con piel no están en metros (el nodo lleva escala 0,01 y la malla va normalizada): todas las medidas de la herramienta son relativas a la altura del modelo.
  - Al segador se le fue con eso la hoja de hueso que le colgaba del brazo y atravesaba el piso (estaba pesada a medias entre cadera y antebrazo).
  - **La mordida de las bestias** metía la cabeza bajo el pecho en el acechador y la criatura (y el perro olfateaba el suelo): la tabla única de giros bajaba pecho, cuello y cabeza ~73° sobre un clip de reposo que en esos dos ya trae la cara colgando. Ahora `BITE_POSES` (`zombieBeast.js`) es una tabla por bestia, con giros negativos que levantan el cuello (la criatura tiene la cara pesada sobre todo a `neck_02`, que la tabla vieja no tocaba), y la sonda de signo gira el primer hueso del que cuelga la cabeza (`isAncestor`), no el primero de la lista. El perro y el acechador muerden al frente, horizontal; la criatura queda con la cara unos 30–40° hacia abajo porque está esculpida en la parte de abajo del cráneo (sería cosa de los pesos del `.glb`).
  - **Desposada y policía, con `tools/fix_skin_weights.mjs`.** La herramienta no servía para los ids de zombi: `loadAvatars` solo carga los 20 cuerpos de la sala, el avatar de un `zombi_*` caía al soldado base y escribía sus pesos sobre la malla del zombi (ahora `ensureBody` en `tools/lib/avatarNode.mjs` carga el cuerpo que falte, y la herramienta comprueba que el avatar lleva la malla del GLB antes de escribir); además el GLB de un zombi tiene 24 huesos y el avatar le agrega seis dedos fantasma, así que admite que el GLB sea el prefijo de la lista y devuelve a la mano lo que pese a esos dedos. La desposada quedó con las opciones de la Novia (`wideSleeves`, `skirt: 0.22`): de 119 cm y 1496 láminas a 23 cm y 121; la falda ya no se rompe en cuñas al correr ni al trepar. El policía viene aparejado encorvado y con los huesos de los brazos fuera de la carne (la mano detrás del antebrazo, la espalda de la chaqueta pesada a la mano): la pasada nueva `stripBack` (`back: true` en `skinRepair.mjs`) devuelve a la columna lo que queda detrás del tronco pesado a un brazo, y con `anatomy: false` y sin cortes bajó de 1197 láminas a 393; al trepar queda un colgajo del hombro de la chaqueta a la altura de la cabeza, y al correr la mano izquierda se dobla contra la cara (es la posición del hueso). Lo correcto sería volver a aparejarlo en pose A en Meshy. Fila nueva en `docs/PERSONAJES_3D.md`.
  - **Verificación final** (cuatro rondas de fichas, `capturas/zombis_revision` a `_revision4`, dos revisores por ronda). Quedaron limpios y sin huecos: ejecutivo, errante, caminante, doctor, fauces, hongo, desposada y el perro. Lo que queda es del propio modelo y sigue bien a su hueso, no se arregla con pesos: los espolones de hueso del segador (50–60 cm desde las caderas, uno roza el suelo) y su cono entre las piernas, las cuñas claras de los tobillos del espectro (30–40 cm, van con los pies), los jirones de la túnica del terror a la altura de las rodillas, el taparrabo plano de la criatura, y motas de 2–5 cm junto a la cadera (enfermera, primero, hongo, ejecutivo, acechador) que no se ven a más de 3–5 m salvo en el cadáver. La mordida de la criatura sigue baja (cara esculpida bajo el cráneo). El **policía** es presentable andando y pegando pero al trepar la chaqueta se abre como una vela de 60 × 90 cm (aparejo torcido: rehacer en Meshy en pose A). La **bestia** (`zombi_bestia`, criatura de muchos miembros con esqueleto humano: garras sueltas, cola como aleta de lona, brazos de 2,4 m al trepar) no es presentable: conviene sacarla del reparto (`ZOMBIE_BODY_VARIANTS`, `ZOMBIE_CONFIG.characters`, hornear y recompilar) hasta aparejarla como bestia con huesos propios. **Sacada del reparto** (decisión del usuario): fuera de `ZOMBIE_CONFIG.characters`, de `ZOMBIE_BODY_VARIANTS` y de `CREDITOS.md`, horneado (`CHARACTERS` pasa a 23) y servidor recompilado; su GLB quedó en `meshy_output/zombis-comunidad/fuera_del_reparto/` (fuera de git) por si se reapareja. Quedan 16 cuerpos nuevos y 23 en total.
  - Los tres cuerpos que quedaron grandes al reducir (`primero` 62k triángulos, `desposada` 39k, `espectro` 30k: `simplify_character.mjs` para en el error 0,01) se dejan así.
- **Pendiente:** las bestias gruñen con las voces de los zombis humanos (un gruñido de perro, en `tools/build_zombie_sounds.mjs`); el destello rojo al herirlas (`triggerDamageFlash`) no llega a su modelo.
- Pasan `cargo test -p cocora-sala --lib zombi` (30), `zombieMode` (con la prueba nueva de que cada id tenga su modelo), lint y typecheck. Meshy: 17 × 5 + 3 × 12 = 121 créditos (quedan 1320).

## Modo Zombie: muros que no se saltan, zombis que trepan casas y tumban puertas (30 de diciembre de 2026)

Cuatro ajustes al modo en los cinco mapas. Parte quedó en el commit `687d62db` (otro chat lo subió a mitad de trabajo: en ese commit la prueba de la casa, la de la puerta y la de la cerca fallan); lo que falta son los dos archivos de la sala y estas notas.

- **Pared invisible sobre los muros.** `ZOMBIE_WALL.blockHeight` (60 m): la caja de choque de cada tramo de barrera y de la cerca sigue esa altura por encima de lo que se ve (`zombieWallBoxes` en JS y `cajas_de_muro` en Rust, horneado como `LAYOUT_BLOCK_HEIGHT`). Saltando desde un techo o un edificio ya no se cruza una barrera sin comprarla (el jefe, que salta 8 m, tampoco). El cliente dibuja solo `barrierHeight` (`zombieWorld.js` resta `blockHeight`). La parte invisible es una caja `wall` normal: también para balas y granadas que crucen por encima del muro.
- **Ninguna manada fuera de la cerca.** El centro de la manada se sorteaba a 2 m del borde del área y cada zombi se reparte hasta 3,5 m alrededor (y se corre 0,8 m más al nacer): en el Malecón y el Valle nacían del otro lado de la cerca. Ahora el borde del área guarda el mismo margen que una barrera cerrada (`PACK_RADIUS + 1.5`), y cada zombi, su corrido y el sitio de cada uno de la manada deben caer dentro del área con un cuerpo de margen (`dentro_del_area`). Prueba: `ninguna_manada_nace_fuera_de_la_cerca` (40 manadas en el Malecón con todas las barreras compradas y las personas en dos esquinas).
- **Trepan casas y edificios, desde la ronda 1.** Se quitó `climbFromRound` (y `zombiesClimbInRound`, `trepan_en_la_ronda`, el campo `trepa` y `SUBE_A_LO_BAJO`): todo zombi con piernas trepa. Antes solo trepaba con la presa a menos de `climbReach` (3 m), así que a quien se paraba en medio de un techo nadie le llegaba. Ahora también trepa, hasta `climbFar` (12 m) de la presa, cuando lo que tiene delante le cierra el paso (`sondear`: pared o escalón) y remata a la altura de la presa o más abajo (`pared_que_se_remata`, con `piso_bajo` en el punto de enfrente): el muro de una casa con la persona en el techo sí; la fachada de un edificio con la persona adentro en un piso alto no, y va por la puerta. Subido en una caja transitable (`subido_en_algo`), va derecho a su presa sin la esquiva de los bots: en el Pueblo `suelo()` no mira las casas y la sonda veía un escalón de 7 m donde no lo hay, y el zombi daba vueltas saltando. Pruebas: `los_zombis_trepan_al_arbol_donde_se_subio_la_persona` (ahora en la ronda 1) y `los_zombis_trepan_la_casa_en_cuyo_techo_esta_la_persona`.
- **Tumban puertas y estallan vidrios.** `romper_lo_que_estorba`: la puerta cerrada (o contraventana) que el zombi tiene delante hacia su presa, a 1,6 m o menos y a la altura de su cuerpo, la golpea cada `hitCooldownMs` con su golpe (`danar_puerta`, aviso `zombie_attack` sin `targetId` y `door_state_changed`) y se queda quieto frente a ella hasta tumbarla; el vidrio que toca lo estalla (`estallar_vidrio`, `window_broken`). Vale en todo mapa con puertas o vidrios en `plano` (hoy el Valle y el barco). El cliente ya atendía esos avisos. Pruebas: `los_zombis_tumban_a_golpes_la_puerta_que_les_cierra_el_paso` y `los_zombis_estallan_el_vidrio_que_tocan`.
- Pasan `cargo test -p cocora-sala --lib zombi` (29), `-p cocora-rules`, fmt y clippy; `zombieMode`, `zombieLayouts`, `novedades`, lint y typecheck.

## Móvil: la partida se veía en negro (30 de diciembre de 2026)

- **Qué pasaba:** en los teléfonos (y en cualquier equipo con calidad «movil») la partida empezaba con el HUD sobre una pantalla negra. Venía del filtro de cine (sección 72, 26 de diciembre): el reescalado de `client/js/core/upscaler.js` quitaba `uCine`, `uLut` y `cineGrade` del programa con filtro de bordes (`UPSCALE_EDGE`), pero `main()` cerraba ese `#ifdef` tras un `return` y el código de RCAS, que los usa, se seguía compilando. El programa no compilaba y la imagen final no se dibujaba.
- **Arreglo:** RCAS va en el `#else` de `main()`, y `setLut` no enciende `uCine` con el filtro de bordes (el cine es solo de media y alta; antes solo forzaba un pase de más).
- Visto con `?movil=1` a 812 × 375 en un servidor aparte (`PORT=3100`, `ACCOUNTS=0`): antes negro con el error del shader en la consola, ahora se ve el helicóptero y el mapa, sin errores. Pruebas: `upscaler`, `movilCalidad` y `cineLook` pasan. Falta un teléfono de verdad.
- Ningún teléfono había dejado este error en `logs/` (la prueba del navegador sí lo dejó): el teléfono con que se vio no estaba jugando contra el servidor de este equipo.

## Modo Zombie en los cinco mapas (29 de diciembre de 2026)

El modo se juega en el mapa del selector de la sala (el botón manda `mapId`); un id sin distribución (los sectores del Malecón) cae al Pueblo atómico.

- `shared/zombieMode.js`: `ZOMBIE_LAYOUTS`, una distribución por mapa (área, `home`, barreras con `axis`/`at`, armas de pared, caja, puestos, salidas y `fence`), `ZOMBIE_WALL` (medidas de los muros) y `zombieLayoutFor(mapId)`. Las barreras cortan el área por cualquier eje y lo alcanzable se mira por medio-planos desde `home` (`zombieReachable(x, z, opened, layout)`). Los muros van por tramos de 6 m que siguen el suelo (`zombieWallBoxes`, `zombieWalls`); en el Valle y el Malecón una cerca de tablas (id `cerca`, no se compra) rodea el área. `ZOMBIE_CONFIG` ya no tiene `mapId` ni `layout`.
- Dónde se juega: Pueblo (como antes), Carguero (la cubierta, barreras este-oeste en proa, popa, castillo y torre), Castillo (la plataforma de la batería y la calle, barreras norte y sur), Valle (la calle de Salento, x 20..200 y z −60..84) y Malecón (un barrio de la ciudad, x −190..−30 y z 250..410). `test/zombieLayouts.test.js` genera los cinco mapas y comprueba que cada puesto y salida esté dentro del área, en tierra, en llano y libre (y sugiere el sitio libre más cercano si no), que las barreras corten el área, que los muros toquen el suelo y que las franjas tengan sitio para las manadas.
- Servidor: `tools/rust/hornearZombis.mjs` hornea `DISTRIBUCIONES` (tipos `Distribucion`, `Barrera`, `Eje`, `ArmaDePared` y `Puesto` en `rust/cocora-rules/src/zombis.rs`, con `se_llega`, `sitios_de_aparicion(area)`, `cajas_de_muro` y `muros`). En `rust/cocora-sala/src/zombis.rs`, `empezar_zombis(opciones)` elige la distribución, `Zombis` guarda `dist` y `area`, cada barrera tiene varias cajas, las compras y las salidas salen de `dist`, y la aparición sortea en el área acotada por las barreras cerradas en los dos ejes, exige tierra firme (`nivel_agua` + 0,3 m) y sitio libre, y en el barco mide el suelo con `suelo()` y no con el terreno (`MapaFisico::multinivel`, nuevo en `cocora-sim`). Al nacer, el zombi solo se corre del punto si ahí también cabe (antes podía caer fuera de la cubierta). Prueba nueva: `se_juega_en_los_cinco_mapas_y_los_zombis_nacen_donde_deben`.
- Cliente: `zombieWorld.js` dibuja cada muro tramo a tramo sobre sus cajas (la cerca sin precio), para los tableros sobre lo que se pisa (`getGroundHeightAt`) y mide las barreras por su eje; `main.js` precarga el mapa de la distribución y la sala manda el mapa del selector.
- Sin probar en una partida con gente; probado con las pruebas de JS y de Rust.

## Rendimiento, diagnóstico y prueba de pasto, portados de la rama de Node (30 de diciembre de 2026)

Las cinco secciones que siguen venían de la rama con servidor de Node. Ahora están en `main`: el trabajador de rayos y la cabecera del perfilador los sirve `rust/cocora-server/src/archivos.rs`, y los tirones los mide `rust/cocora-sala/src/tirones.rs`.

## Prueba: pasto de hojas sueltas, `?pasto=hojas` (27 de diciembre de 2026)

Solo con `?pasto=hojas` en la dirección (`?pasto=hojas:60` cambia el radio; por defecto 45 m, nunca en el móvil). Sin el parámetro no cambia nada. Es una prueba para decidir si se queda.

- `client/js/world/grassBlades.js`. En vez de las matas de tarjetas de `groundCover.js`, una hoja por cada punto de una rejilla de 16 cm (unas 39 por m²), corrida al azar en su casilla. Las flores siguen siendo las de `groundCover.js`.
- **Mapa de pasto.** Cada bloque de 8 m anota, cada 50 cm, qué pasto crece (ninguno, bajo, medio, alto) y la altura del suelo. Dónde puede crecer lo decide `groundCover.canGrowAt`, igual que las matas. El tipo sale de `grassTypeAt`: bajo junto a caminos y en cafetales, medio en la montaña, y alto en manchas del valle (`patchNoise`).
- **La curva va en la GPU.** Cada hoja es una instancia con raíz, alto, giro, doblez y un número al azar; el sombreador la dobla, le da ancho, color y viento. 15 puntos hasta 18 m; más lejos 7 puntos y solo la mitad de las hojas. En el último tramo del radio se encogen hasta desaparecer, y con la distancia se ensanchan para que no se vean como granos.
- **Las matas siguen a lo lejos.** El material de las matas lleva un hueco (`hole` en `createWindFoliageMaterial`, `materials.js`): las que están cerca del jugador se encogen a nada y van creciendo entre el 45 % y el 90 % del radio de las hojas. En ese mismo tramo las hojas toman el tono de las matas (`uFarTint`), crecen hacia su alto (`uFarGrow`) y desaparecen por manchas de 90 cm, cada una a su distancia, de modo que las que quedan se ven como matas sueltas. Los dos valores se afinaron a ojo con las capturas. Es un programa aparte (`…-hole`) que solo se crea en la prueba. Los dos sombreadores comparten los datos de `createBladeUniforms`.
- Enganche: `materials.js` la crea si la dirección lo pide, `world.js` la reinicia con el mapa y `lights.js` la actualiza. `groundCover.js` no cambia.
- `tools/perf/pasto_ab.mjs`: alterna matas y hojas en la misma partida y la misma vista (cámara fija en la pradera con más pasto) y mide cada una. Uso: `PORT=3187 node tools/perf/pasto_ab.mjs alta 45 capturas/pasto`, con un servidor recién abierto en ese puerto.
- Prueba: `pastoHojas`. Capturas en `capturas/pasto/`.

Medido en este equipo (Intel UHD 620, calidad alta, 1366×768, con muchos otros procesos abiertos, así que es orientativo). Solo hojas: mirando al frente, matas 15–17 FPS y hojas 13,6–14,4; mirando al suelo, matas ~19 y hojas ~18. Con las matas a lo lejos (otra pasada, con el equipo más cargado): al frente matas 11–14 y hojas 9–12; al suelo matas 14–17,5 y hojas 14–15; desde 9 m de alto matas 11–12 y hojas 10,4–10,9. Falta medir con el equipo libre y en un equipo con tarjeta gráfica.

Pendiente si se queda: las matas de dentro del hueco se siguen armando y pasando por la GPU aunque no se vean; las hojas no se aplastan al pisarlas ni se apartan de un cuerpo tendido; no siguen los ajustes de calidad ni el alivio de rendimiento.

## Árboles de rayos de la cámara en un hilo aparte (27 de diciembre de 2026)

Perfilando la entrada a Práctica en el Cocora, armar los árboles de cajas (three-mesh-bvh) del rayo de cámara ocupaba unos 2,5 s del hilo principal (204 geometrías, 522 000 triángulos). Ya iba en ratos libres, pero una geometría grande no se puede partir.

- **Cambio** (`client/js/world/raycastAccel.js`, `scheduleBoundsTrees` en `client/js/world/terrain.js`): los árboles se arman en un trabajador, una geometría tras otra. Se le manda una copia de posiciones e índice y devuelve el árbol; la geometría que se dibuja no cambia. Mientras llega, el rayo usa el recorrido normal, igual que antes.
- **El trabajador** es el que trae three-mesh-bvh ya empaquetado con three (`src/workers/generateMeshBVH.bundled.worker.js`): un trabajador no ve el importmap de la página. `rust/cocora-server/src/archivos.rs` lo sirve en `/vendor/three-mesh-bvh-workers` y `electron-builder.servidor.json` lo copia al instalador.
- **Respaldo:** sin `Worker`, o si el archivo no carga, vuelve al armado en ratos libres de antes. `flushBoundsTrees` sigue armando en el acto lo que falte.
- **Medido** (una corrida antes y una después, Práctica en el Cocora, calidad alta, Chrome sin ventana con la caché de shaders llena): el armado pasa de unos 2,5 s a menos de 0,1 s en el hilo principal; las 204 geometrías quedan con árbol. Las cuatro tareas de ~0,8 s del comienzo de la partida siguen ahí: no eran esto.
- **Sin comprobar:** el instalador de Electron con el archivo nuevo (no se compiló).
- **Hay que reiniciar el servidor** para que sirva el trabajador; con un servidor viejo el cliente avisa en la consola y usa el respaldo.
- Pruebas: tres nuevas en `raycastAccel` (con un trabajador de mentira). Pasan `cargaMapa`, `armadoPorTramos`, `vistasCamara`, `staticFiles` y `desktopServer`.

## Armado del mapa: más rápido y sin dejar la pantalla parada (26 de diciembre de 2026)

El diagnóstico de congelamientos (más abajo) mostró que los avisos «CONGELADO · en la sala» eran el armado del mapa tras pulsar JUGAR: 7,2 s en el navegador del jugador, con fotogramas de hasta 1,1 s. Aún sin commit.

- **Por qué se veía parado.** El armado ya iba por pasos, pero cedía con `scheduler.yield()`, cuya continuación tiene prioridad sobre el resto de tareas: encadenada paso tras paso, el navegador no pintaba ni atendía temporizadores hasta que la cadena se cortaba. Resultado: un fotograma por segundo y el latido de `errorLog.js` sin correr, que lo contaba como congelado. Ahora `buildFromSeedAsync` (`client/js/world/world.js`) usa `createSlicer(12)` (`client/js/core/yieldToMain.js`): tramos de 12 ms que ceden con `yieldForPaint`, una tarea normal por `MessageChannel`.
- **Generar el mapa cuesta la mitad.** En Node, de unos 1 000 ms a unos 520 ms por mapa (mínimo de 7, mismas casas). Buscar sitios dentro de las casas (botín, arbolito y cofres) hacía miles de consultas a `queryNear`, y cada una devolvía cientos de cajas de la casa. `areaColliders` (`shared/map/destructibleHouses.js`) arma una rejilla propia de 1 m por casa y `findLootSpots`, `isEnclosed` y el techo de los cofres consultan ahí; `nearbyIn` evita comparar cada sitio con todos los demás. `growRootMounds` (`buildings.js`) descarta las raíces lejanas antes de calcular la distancia. El servidor genera el mismo mapa al empezar la partida, así que también le quita esa pausa.
- **Un paso por casa.** `placeDestructibleHousesSteps` cede después de levantar cada una (antes las 15 iban en un solo tramo).
- **El mapa es el mismo.** Comparado contra el código anterior con los mismos datos en tres semillas: todas las claves del mapa dan igual salvo dos contadores internos del índice de choques (`_stamps` y `_queryStamp`, que cuentan consultas). Prueba: `armadoPorTramos`.
- **Medido en el navegador de prueba** (calidad alta): el hueco más largo del hilo principal al cargar bajó de 2,8 s a 0,95 s. Lo que queda son pasos que aún van enteros: el mundo de colisión (`fisica`, 0,6 s), el terreno (0,4-0,6 s) y las casas del cliente (un paso de 0,9 s). Tiempo de trabajo por fase en esa prueba: mapa 0,7-1,0 s, estructuras 0,9-1,5 s, física 0,6 s, terreno 0,4-0,6 s.
- **El arranque ya no va en una sola tarea.** Otro aviso del jugador mostró un bloque de 2,4 s al abrir el juego, con la pantalla de carga puesta. Desde `await Promise.all(preloadJobs)` hasta el final de `main.js` todo corría seguido. Ahora `main.js` cede (`yieldForPaint`) antes de crear el mundo, después, tras armar los aviones (que salieron del constructor: `new VoxelWorld(scene, { deferAircraft: true })` y luego `world.initAircraft()`) y antes de crear al jugador. Por defecto el constructor sigue armando los aviones, para las pruebas y herramientas. En el navegador de prueba la tarea más larga del arranque pasó de una sola con todo junto (1,8 s en una corrida lenta) a tres de 0,42, 0,29 y 0,29 s. Cuánto tarda cada parte queda en `window.__boot.mundo`: materiales 0,4-0,8 s, aviones 0,3-0,5 s.
- **Lo que señaló el perfilador no era.** Dio un 27 % a la mata de café, un 15 % al arma de la vitrina y un 10 % a las ondas del río; medidas en frío, la mata tarda 28 ms y las ondas 14 ms (el arma de la vitrina no se midió aparte). Lo que de verdad pesa dentro de «materiales» son la textura del muro de piedra (174 ms: 512 × 512 píxeles contra 35 puntos) y los prototipos de vegetación (128 ms). No se tocaron.
- **Huella del mapa (`mapFingerprint`): falla, y no solo por esto.** Otro chat tiene sin commit casas rehorneadas (`shared/map/casas3d.data.js`), que cambian casas, puertas, botín y terreno; este cambio solo mueve los dos contadores. No se regeneró la referencia para no dar por buenos datos ajenos a medias: quien cierre lo de las casas debe correr `UPDATE_MAP_GOLDEN=1 node --test test/mapFingerprint.test.js` dos veces.
- **Ojo con el perfilador del navegador:** sus porcentajes por función no son tiempo (toma más muestras en unos tramos que en otros). Dio un 35 % a la búsqueda del andén, que medida aparte tarda 9 ms. Para tiempos, `world.buildTimings`.

## El juego se congelaba varios segundos al entrar a la sala (26 de diciembre de 2026)

En `logs/errores-*.log` había decenas de avisos «CONGELADO · en la sala» de 3,5 a 11 s, entre 20 s y 2 min después de abrir el juego, en cualquier calidad y siempre en la Intel UHD 620. Aún sin commit.

- **Causa.** El precalentado de shaders (`warmUpGpu`, `core/quality.js`) compilaba cada programa para dibujar directo en el lienzo (salida sRGB) cuando la escala interna era 1, pero con postproceso (brillo y color, calidades media y alta) la escena se dibuja en la textura del reescalado (salida lineal), que es otra variante de cada programa. El primer fotograma de la sala compilaba de golpe esas variantes: 39 programas nuevos y 5,0 s con el hilo parado en `getProgramInfoLog`. La regla estaba escrita dos veces y no coincidía: `upscaler.scale < 0.999` en `main.js` y otra más amplia en `SceneUpscaler.render`.
- **Arreglo.** Una sola regla, `SceneUpscaler.usesTarget()` / `sceneTarget()`, que usan `render`, el precalentado (`getSceneTarget`) y `prerenderView`. Además el destino ya no cambia en plena partida: con postproceso «en reserva» (el gobernador lo salta en su último escalón, `setPostFx(null, true)`) o con una escala que puede bajar de 1 (`alwaysTarget`), la escena sigue yendo a la textura. Antes ese cambio pedía otra vez la otra variante de todo. El precalentado compila también los cuatro programas del postproceso (`postFx.warmScenes()`, cada pase con su destino real) y los de profundidad del primer mapa de sombras, que three dibuja antes de contar las luces del fotograma.
- **Medido** en esta máquina, calidad alta, con la caché de shaders del navegador anulada (una constante distinta en cada shader, como un perfil recién creado): el primer fotograma de la sala pasó de 5,0 s a 1,2 s y de 39 programas nuevos a 8. Saltar el postproceso ya no compila ninguno. Pruebas: `upscaler`, `movilCalidad`, `postFx`, `gpuWarmUp`.
- **Cómo se midió.** Un puente local delante del servidor de prueba que añade la cabecera `Document-Policy: js-profiling` (para `new Profiler()`) y mete un script que anota los huecos del hilo principal, envuelve las llamadas de WebGL (con la pila de las lentas) y le pone la sal a los shaders. `window.__boot.programsAtShaders` y `programsFirstFrame` dicen qué programas se crearon en el primer dibujo; comparando sus `cacheKey` sale qué opción cambió.
- **No bastó (mismo día).** Con el arreglo ya puesto, el navegador del jugador (Edge) avisó tres congelamientos más en la sala: 3,5 s al abrir y 4,3 y 4,7 s al volver de dos partidas. Se midió la vuelta a la sala con el mismo método (abandonar y dejar que la partida termine, calidad alta, caché de shaders anulada) y en el navegador de prueba no hay ningún hueco de más de 0,4 s: no se reproduce. Lo que corre ahí es `backToLobbyWork` (`lobbyShowcase.resume`, que recupera su contexto WebGL; `needCharacter`; los retratos) y, si la partida terminó, `onReturnedToLobby` (`setWeaponSkins`, entre otros).
- **El aviso ahora dice la causa.** `client/js/core/freezeProbe.js`: un perfilador de JavaScript del navegador (`new Profiler`, una muestra de la pila cada 20 ms) y los fotogramas largos (`long-animation-frame`). Al detectar un congelamiento, `errorLog.js` le pide el resumen de ese tramo y lo manda en el aviso: las funciones donde estuvo parado el hilo con su parte del tiempo, y qué tarea ocupó el fotograma. `rust/cocora-server/src/archivos.rs` manda `Document-Policy: js-profiling` con la página, que es lo que deja crear el perfilador; sin él quedan los fotogramas largos. `?sinperfil` lo apaga. Comprobado de punta a punta con un bloqueo provocado de 4,2 s: el aviso llegó a `logs/` con «fotograma de 4330 ms: 4200 ms (anónima) [TimerHandler:setTimeout]». Las muestras de código pegado desde la consola salen «sin pila a la vista» (el navegador solo da las de archivos del juego). Pruebas: `congeladoCausa`, `clientErrors`, `staticFiles`.
- **Siguiente paso:** leer el próximo «CONGELADO · en la sala» de un jugador en `logs/errores-*.log`: trae las funciones. No se midió cuánto cuesta el perfilador en plena partida; si se nota, limitarlo a la sala.
- **Queda.** En ese primer fotograma aún se crean 8 programas (unos 0,5 s con la caché vacía): los brazos de primera persona (variante sin mapa de entorno), calcomanías, huellas y casquillos (se compilan sin instancias y se dibujan con ellas), las dos partículas de `three.quarks` y una variante de profundidad con textura. En la pantalla de carga hay una pausa de 2,3 s: 1,4 s son el shader con que three convierte el mapa de entorno, que se compila en el primer uso. Al pulsar JUGAR, armar el mapa detuvo el hilo 3,1 s. No se sabe por qué el navegador del jugador llega con la caché de shaders vacía en cada carga; con el arreglo ya no depende de ella.

## Registro de tirones: atascos y ráfagas de los pasos de cada jugador (26 de diciembre de 2026)

Un jugador reportó que al dispararle a un rival en movimiento, este «se pega» un instante y luego «se lanza» en esa dirección. La causa probable, aún sin confirmar: el servidor solo mueve a un humano con los pasos que manda su juego (`runQueuedInputSteps`); si dejan de llegar se queda quieto y, cuando llegan juntos, se pone al día a más del ritmo normal. Esto solo mide; no cambia el movimiento.

- **Qué hay.** `rust/cocora-sala/src/tirones.rs` cuenta, por jugador y solo durante la partida, los atascos (3 ticks o más sin pasos, 150 ms) y cómo se vació la ráfaga. Los engancha `server/room/playerActions.js` (tres llamadas a `this.inputStalls?.`) y el resumen sale en `announceGameOver` (`lobby.js`). Lo enciende `rust/cocora-server/src/archivos.rs`; `TIRONES=0` lo apaga. Los bots no pasan por ahí.
- **Dónde leerlo.** `logs/tirones-AAAA-MM-DD.log` (la misma carpeta de los errores). Una línea por atasco: `Nombre · quieto 500 ms (iba a 5,5 m/s) · llegaron 30 pasos juntos · se puso al día en 250 ms a ×2,4 del ritmo normal (máx 10 pasos en un tick) · recorrió 2,7 m`. Al final de la partida, una línea `RESUMEN` con cada jugador (también en la consola, con `[tirones]`).
- **Cómo decidir.** Si el rival que se vio dar el tirón tiene atascos a esa hora con «iba a» mayor que 0, la causa es esta y toca suavizar la ráfaga o el dibujo del remoto. Si no tiene, la causa está en quien mira (fotogramas o su propia red). «Pasos tirados» es otra cosa: la cola se llenó y ese jugador rebotó.
- **Pendiente:** jugar una partida con gente y leer el archivo. Una partida que termina sin `announceGameOver` no deja resumen, pero sí las líneas de cada atasco. Prueba: `tirones`.

## Marcas de entrada y salida en las cercas (27 de diciembre de 2026)

Solo cliente. Cuando una bala atraviesa una cerca de madera queda el hueco de entrada y, en la cara de atrás, una salida astillada, con astillas hacia el tirador en una y hacia adelante en la otra.

- **La marca va en la tabla, no en la caja.** La colisión de una cerca es una fila de cajas rectas que la envuelve; la cerca dibujada va girada y tiene huecos. `client/js/world/fenceCrossing.js` cruza el tiro con los triángulos del modelo de cada cerca (matrices de origen del `InstanceCuller` del bloque) y da la cara de entrada y la de salida. Si el tiro pasa entre dos tablas no hay marca; en los pilares de piedra de las puntas tampoco.
- `decals.js`: `addPierceMarks` (lo llama `bulletImpactAt` de `main.js` antes de mirar si dio en alguien) y un lote nuevo de marcas de salida. `addBulletHole` ahora salta la cerca atravesada y pone el hueco donde la bala terminó: antes un tiro que cruzaba una cerca no dejaba marca en ningún lado. La bala que se queda en la cerca deja su hueco en la tabla.
- Las cercas suenan a madera (`fence` en `TAG_MATERIAL` de `sfxRegistry.js`); antes sonaban a piedra.
- Qué atraviesa cada arma no cambió: lo decide el servidor (`pierceRuleFor`). El cliente lo deduce de que la bala terminó más allá de la cerca.
- Puertas y contraventanas siguen sin marca. `balcony_rail` está en la lista pero hoy ningún mapa crea ese colisionador.
- Prueba: `marcasCerca`.

Visto en Práctica llamando a `decals.addPierceMarks` desde la consola sobre cercas reales: las marcas quedan en el travesaño y en el poste por los dos lados, y por el hueco no sale nada. Sin probar con un disparo de verdad: las astillas y el sonido de la entrada y la salida.

## Programas de sombra y contorno que el precalentado no cubría (27 de diciembre de 2026)

Con la caché de shaders llena, al entrar a Práctica en el Cocora quedaban seis programas que se compilaban al dibujarse por primera vez: 0,85 s en total, en tirones de 0,04 a 0,23 s. (Con `?debug` parecen 3 s: ese modo deja encendida la revisión de errores de shaders, que hace esperar en cada programa.)

- **Sombras de objetos con textura** (`shadowDepthMaterialFor` en `client/js/core/quality.js`): three usa un solo material de profundidad para lo que no recorta, pero le copia la textura del material de cada objeto antes de dibujarlo, así que su programa lleva `USE_MAP`. La réplica del precalentado no ponía textura y solo compilaba la variante sin ella. Ahora hay una variante compartida por lado y canal de textura.
- **Mallas con varios materiales** (casas destructibles): la pasada de sombras del precalentado se las saltaba. Ahora cada material lleva su material de profundidad.
- **Contorno de los demás soldados** (`avatarOutline.js`): se crea al dibujar al primer rival y su programa es propio; los avatares de muestra no lo traían. `addWarmAvatar` (`client/js/player/avatarWarmUp.js`) se lo pone a los que no son el jugador local.
- **Medido** (una corrida por paso, servidor recién arrancado, revisión de errores apagada como la tiene un jugador): espera en el primer uso de los programas al entrar a la partida, 852 ms → 309 ms con el primer arreglo → 42 ms con los tres; ningún programa compilado al dibujar. El precalentado de la partida pasa de unos 0,53 s a 0,68 s y el calentamiento de avatares de la sala de 1,1 s a 1,5 s, los dos por tramos.
- **Ojo al medir:** la partida de práctica sigue viva en el servidor al cerrar el navegador; una segunda corrida contra el mismo servidor entra a mitad de partida y no es comparable.
- Pruebas: una nueva en `gpuWarmUp`. Pasan `avatarWarmPlan`, `upscaler`, `movilCalidad` y `postFx`.

## Superficies del Castillo San Felipe (30 de diciembre de 2026)

Traído de la carpeta de trabajo. `client/js/world/castilloSurface.js`: más luz de ambiente en las murallas, relieve y grano fino en sus materiales (en calidades bajas, solo la luz). Solo cliente.

## Posturas del salto al aterrizaje (29 de diciembre de 2026)

Traído de la rama `feat/texturas-casas-ventanas-puertas-paracaidas`.

- Posturas de caída libre, apertura, colgado, sombrilla y aterrizaje (`client/js/player/airPose.js`) y vaivén bajo el paracaídas (`chuteSwing.js`). Solo dibujo. Pruebas: `paracaidasPoses`, `paracaidasVaiven`.
- Zonas de impacto `dive` y `chute` rehechas y `diveHead` nueva para la picada, en `shared/hitbox.js` y en el servidor de Rust (`impacto.rs`, `datos.rs`). Prueba de paridad: `cargo test -p cocora-rules --test impacto_paridad`.
- Sin probar en una partida.

## Mapa nuevo: Castillo San Felipe (29 de diciembre de 2026)

Traído de la rama `feat/texturas-casas-ventanas-puertas-paracaidas`.

- La fortaleza de Cartagena, escenario pequeño elegible en la sala y en Resurgimiento y Carrera de armas (no en Captura la bandera ni en Zombie).
- Navegador: `shared/map/scenarios/castillo.js` y el modelo (`npm run castillo`), con sus fotos de carga.
- Sala: `rust/cocora-map/src/escenarios/castillo.rs`, idéntico bit a bit a JavaScript en las 5 semillas. Disparos y bots usan la malla fina (`MallaSuelo`).

## Modo Zombie: rondas en oleadas, zombis que trepan, jefes que arrojan cosas y cartel de revivir (29 de diciembre de 2026)

- **Rondas en oleadas.** Cada ronda llega en `wavesPerRound` (3) oleadas, cada una algo mayor (`zombiesForWave`, en Rust `zombis_de_la_oleada`, suman lo de la ronda). Entre oleadas hay `waveBreakMs` (12 s) para comprar; tras la última sale el jefe, y luego `roundBreakMs` (25 s, antes 5). `zombie_round` trae `wave`, `waves` y `waveTotal` al empezar una oleada, `waveCleared` al limpiarla y `cleared` tras el jefe. El HUD (`zombieHud.js`) dice la oleada y cuenta atrás en las pausas.
- **Dificultad progresiva.** Al principio caminan (trotan desde la ronda 3, corren desde la 6 y, corriendo, ganan 0,1 m/s por ronda hasta 8,2), pegan 15 y suben 5 por ronda hasta 45 (`zombieHitForRound` / `golpe_de_la_ronda`), tienen menos vida (130 + 110 por ronda) y son menos al inicio (`6 + 3r + 0,35r²`). La primera ronda espera 10 s.
- **Más difícil (ajuste tras probarlo):** `8 + 3,5r + 0,4r²` zombis (12 en la ronda 1, 36 en la 5, 83 en la 10), vida 160 + 125 por ronda, pasos 3,6 / 5,6 / 7,4 m/s (trotan desde la 2, corren desde la 5, tope 8,4), golpe 20 + 6 por ronda hasta 50, manadas cada 3,6 s (mínimo 1 s), trepan desde la 3, y el jefe arroja cada 3,6 s con 42 de daño. Las cifras de los dos puntos de abajo son las de antes.
- **Suben a lo bajo y pegan hacia arriba** (arreglo: en las jardineras del pueblo, 1,77 m, la persona quedaba a salvo en las rondas 1 y 2). Cualquier zombi, en cualquier ronda, sube a lo que tenga delante si su presa está a 2,3 m o menos sobre sus pies (`SUBE_A_LO_BAJO` en `zombis.rs`); más alto sigue siendo desde `climbFromRound`. Golpean hasta 2,3 m hacia arriba (`ALTO_DEL_GOLPE_ARRIBA`) y, si la presa está más de 1 m por encima, con 0,5 m más de alcance (`ALCANCE_HACIA_ARRIBA`). Prueba: `desde_la_ronda_1_suben_a_la_jardinera_y_pegan_hacia_arriba` (falla con las reglas de antes).
- **Trepan** desde la ronda 4 (`climbFromRound`; el jefe siempre): si su presa está más de 1,3 m por encima y a menos de 3 m, suben por lo que tengan delante a 4,2 m/s hasta pasar su altura (`trepando` en `Zombi`, `move_mode` `vault_climb`). Así ya no sirve subirse a un árbol. El cliente pone los brazos de trepar (`zombiePose.js`).
- **Los jefes arrojan cosas** (`rust/cocora-sala/src/zombis_lanzar.rs`, ajustes `boss.throw*`): cada 4,2 s, con su presa a 7–40 m, se paran, levantan una piedra, un terrón o, si tumbaron una casa cerca, un trozo de casa, y lo arrojan en arco a donde va a estar. Hace 38 a quien toque y hasta 18 alrededor al caer. Avisos `zombie_throw` (con la parábola) y `zombie_throw_hit`; el cliente lo dibuja con la misma cuenta (`client/js/world/zombieThrows.js`), lo lleva sobre la cabeza del jefe mientras lo levanta (`zombieHandsPosition`) y deja polvo y astillas al caer.
- **Cartel de revivir** (`layout.reviveStation`, `costs.revive` = 2500): quien cae ya no vuelve solo en la ronda siguiente; vuelve al empezar la siguiente oleada (o la primera de la ronda siguiente) si un aliado pagó el cartel, que revive a todos los caídos. Compra `zombie_buy` con `kind: 'revive'` (aceptado en `limpieza.rs`), aviso `zombie_revive`, y `revive` en `zombie_state`.
- **Arreglo:** la manada se reparte hasta 3,5 m alrededor de su centro y podía nacer en parte al otro lado de una barrera cerrada (también la que llama un jefe a su lado). Ahora cada zombi nace en una franja abierta (`en_lo_abierto`) y el centro queda a `PACK_RADIUS + 1,5` m de las barreras cerradas.
- **Avisos y potenciadores.** El aviso grande (`.zh-banner` en `hud.css`) iba con `left: 50%` y se partía en dos líneas cuando el texto era largo («Oleada 1 de 3 superada»); ahora va en una línea (`max-content`, `nowrap`) con la letra según el ancho de la pantalla. Cada potenciador tiene su modelo: cuatro CC0 de Poly Pizza (`client/assets/models/powerups/`, `powerup_<tipo>` en `cocoraAssets.js`, créditos en `CREDITOS.md`), con halo, columna de luz, chispas que suben y un aro de su color (`client/js/world/zombiePowerups.js`). Si el GLB aún no cargó, sale uno hecho por código.
- Pruebas: `test/zombieMode.test.js`, las de `cocora-rules` y `rust/cocora-sala/src/pruebas/zombis.rs` (oleadas y pausas, trepar al árbol, lanzamiento, cartel, manadas junto a la barrera). No hay partidas congeladas de zombis: las 85 siguen iguales.
- **Pendiente:** el jefe que embiste en línea recta podría, en teoría, chocar de lado contra una barrera; no se vio cruzarla.

## Bebidas y mochila en rueda (29 de diciembre de 2026)

Traído de la rama `feat/texturas-casas-ventanas-puertas-paracaidas`.

- Agua de panela (la zona no quita vida), chicha (35 % menos daño) y lulada (cura 5 por segundo). Se lleva una de cada una; `L` toma la elegida y `6` cambia.
- Sala: `rust/cocora-sala/src/bebidas.rs` (con sus pruebas), botín, cofres del bar, mensaje `player_drink` y aviso `drink_used`; `drinks` es un campo privado de la instantánea.
- Navegador: barra, mochila en rueda (`ui/backpackPanel.js`) y brillo de quien la toma.
- Se rehicieron las partidas congeladas que cambiaron por el botín.

## Modo Zombie: el servidor ya no se cae con más de 48 zombis (28 de diciembre de 2026)

La multitud de Detour de los bots (`rust/cocora-bots/src/multitud.rs`) tiene sitio para 48 (`MAX_AGENTES`), y el Modo Zombie llega a 72 vivos con varios jugadores (`maxAliveCap`). Al pedir sitio para el 49, `guiar` abortaba con «más bots que agentes» y la sala perdía ese tick entero; en la sesión de la LAN de hoy se repitió muchas veces. Ahora el que no cabe sigue con su ruta de siempre (`guiar` devuelve `None`, como fuera de la malla) y vuelve a pedir sitio el tick siguiente.

- Prueba: `rust/cocora-bots/tests/multitud_llena.rs` (60 bots en el Pueblo atómico). Las de paridad de la navegación y las 85 partidas congeladas siguen iguales.
- **Pendiente:** los zombis que no caben no esquivan a los demás con la multitud; si se nota que se amontonan, se puede subir `MAX_AGENTES` (cambia la malla de proximidad de Detour: revisar `nav.txt`).

## Pueblo de Salento, casas más amplias y parcelas de café, en el servidor de Rust (28 de diciembre de 2026)

Traído de la rama `feat/texturas-casas-ventanas-puertas-paracaidas`.

- Mapa (`shared/map/` y `rust/cocora-map`): calle de Salento con sus andenes, edificios de pueblo, casas más amplias, alféizares saltables (`vault.js` y `cocora-sim`), arbolito y cofres en las casas, parcelas de café despejadas.
- Sala (`cocora-sala`): puertas y contraventanas según la hora, regalo de cada arbolito y cofres, y todo regalo u objeto queda alcanzable.
- Se regeneraron vectores, huellas, la malla de los bots, las bases y las partidas congeladas del Valle.
- Falta: las bebidas (el cofre del bar trae de momento granadas y vendas).
- El cliente dibuja las casas con la luz de noche. Sin probar: la noche en pantalla y una partida con gente.
## Modo Captura la bandera (28 de diciembre de 2026)

Dos escuadras en el Pueblo atómico o en el Carguero, cada una con su bandera en su base. Se roba la del rival y se lleva a la base propia; solo cuenta con la bandera propia en casa. Va montado sobre el Resurgimiento: mismas escuadras, reaparición a los 5 s, cajas de caídos y bots.

- **Reglas (servidor).** `rust/cocora-sala/src/bandera.rs`, con `Tipo::Bandera(Banderas)`. Cada bandera está en su base, la lleva alguien o está caída. Un rival a menos de `CTF_PICKUP_RADIUS` la recoge; quien la lleva y cae (o se va) la deja en el piso que tenía debajo; uno de los suyos la devuelve al tocarla, y si nadie la toca vuelve sola a los `returnSec`. Se entrega a `CTF_CAPTURE_RADIUS` de la base propia. Nada se toma desde otro piso (`CTF_REACH_HEIGHT`), que es lo que importa en el Carguero.
- **Cómo termina.** Al llegar a `capturesToWin` o al acabarse el tiempo: gana quien tenga más capturas y, con las mismas, la escuadra con menos muertes. Las bajas no dan puntos (`muerte_en_resurgimiento` solo las suma en Resurgimiento).
- **Configuración.** `shared/ctfMode.js` (`sanitizeCtfConfig`): tamaño de escuadra, capturas para ganar, duración, cuánto espera una bandera caída, arma inicial, bots y mapa. Se hornea con `tools/rust/hornearReglas.mjs` (`ConfigBandera` en `rust/cocora-rules/src/bandera.rs`). Mensaje `set_ctf_config`, `ctfConfig` en `lobby_state` y `ctf: true` en `start_game`.
- **Red.** El marcador es el del Resurgimiento (`resurgence_state`, con `kind: 'ctf'` y `flags`: estado, sitio, base y quién la lleva). Cada cosa que le pasa a una bandera sale además en `ctf_flag` (`taken`, `dropped`, `returned`, `captured`).
- **Bots.** Sin enemigos a la vista (`meta_de_bandera`, desde `meta_de_equipo`): quien lleva la bandera va a su base; uno de cada dos va por la del rival y los otros recuperan la suya si anda fuera o acompañan a quien lleva la del rival.
- **Cliente.** Tarjeta y panel del modo en el menú (`teamLobby.js` con `mode: 'ctf'`). En la partida, `client/js/world/ctfFlags.js` dibuja las dos banderas (la tela mira a la cámara; caída queda ladeada; a cuestas sigue a quien la lleva) y el aro de cada base. `teamHud.js` pone una marca sobre cada bandera, otra sobre la base propia cuando llevas la del rival, y el aviso de cada suceso (`ctfText.js`).
- **Pruebas.** 10 de sala (`pruebas/bandera.rs`: robar, entregar, soltar, devolver, vuelta sola, fin por capturas y por tiempo, Carguero y bots en los dos mapas), 2 de `cocora-rules` y `test/ctfMode.test.js`. Las 85 partidas congeladas siguen igual.
- **Visto en el juego.** El panel de la sala, la partida en los dos mapas, las banderas con sus marcas y a los bots robándolas y perdiéndolas. No se vio una captura completa hecha por una persona ni la pantalla final.
- **Pendiente.** La bandera no sale en el minimapa. No tiene sonidos propios (usa el de victoria y el de selección). Quien la lleva no tiene ninguna desventaja. No tiene pantalla de carga propia.

## Disparar corriendo da donde apuntas, y la zona del Valle más lenta (28 de diciembre de 2026)

Traído de la rama (`8c8de040`).

- `rust/cocora-sala/src/combate.rs`: el margen que se acepta al origen del disparo crece con los pasos en cola y la rapidez (antes 2,1 m fijos: corriendo, la bala salía en paralelo desde la posición vieja). Con su prueba.
- `STORM_PHASES`: 6 minutos desde que todos aterrizan hasta que se cierra (antes 3 min 17 s).
- Se rehicieron las 85 partidas congeladas; con los valores de antes salían iguales.

## Las zonas de impacto siguen a la cabeza al mirar arriba y abajo (28 de diciembre de 2026)

Traído de la rama (`ff9088da`). La cabeza dibujada y su zona pasan de 17 cm de desfase a 4 de pie: mirando abajo las zonas de encima de la cintura bajan, mirando arriba se echan atrás más, y agachado la cintura va a 0,75 m.

- `shared/hitbox.js` (`hitboxLook`, `hitboxWaistY`) y su puerto en `rust/cocora-rules/src/impacto.rs`.
- Se regeneraron los vectores de impacto y se rehicieron 10 partidas congeladas; con los valores anteriores las 85 salían iguales.
- Prueba: `miraZonas`.

## Luces de noche: farolas, faros, postes y estrella (28 de diciembre de 2026)

Traído de la rama `feat/texturas-casas-ventanas-puertas-paracaidas` (parte de `8c8de040`), sin las casas con la luz prendida, que van con el bloque de las casas.

- `client/js/world/lampGlow.js`: resplandor en la cabeza de cada farola del Cocora, solo de noche.
- Faros de los vehículos hechos por código (`setVehicleNightLights`), estrella del árbol y bombillos de los postes del Pueblo atómico, para que el brillo los tome.
- Entrar o salir del campo de pruebas vuelve a aplicar la hora: antes una partida de noche empezaba con el sol de día.
- Prueba: `lampGlow`.

## La mano va a lo que se toca con la tecla E (27 de diciembre de 2026)

Segundo paso de la cinemática inversa. En tercera persona la mano izquierda iba a un punto fijo delante del cuerpo; el punto real (la manija, el objeto) solo lo usaba la primera persona.

- **El punto real llega al avatar.** `playInteract(kind, target)` (`soldierAvatar.js`) y `play(k, target)` (`tpInteract.js`) reciben un punto del mundo. El jugador propio le pasa el mismo que a la primera persona (`viewmodel.js`); para los demás, `remoteGesture` de `main.js` lo saca del aviso del servidor: la manija con `doorGrip` (donde está la hoja antes de girar), el objeto recogido, el regalo y la tapa de la caja.
- **Cómo llega la mano.** Si el punto queda delante y a menos de 1,7 m del hombro, el tronco se inclina lo que le falte al brazo (hasta 0,35 rad en puertas y 0,6 en objetos, regalos y cajas), el hombro se adelanta y la mano va al punto; si aun así no llega, el brazo queda estirado hacia él. Detrás o lejos, la mano va a su punto de siempre. En la puerta se suma al clip de abrir (no a la patada).
- **La columna de este esqueleto va Spine02 → Spine01 → Spine de abajo arriba.** Inclinar `Spine` casi no mueve el hombro; hay que inclinar desde `Spine02`.
- **Medido con el avatar en Node** (distancia mínima de la mano al punto): manija a 0,55 m del cuerpo, de 21 cm a 4; a 0,80 m, de 42 a 27; a 1,10 m, de 71 a 55. Tapa de caja a 0,60 m, de 59 a 38; regalo, de 76 a 56; objeto en el suelo, de 89 a 69.
- **Lo que no se logra.** La mano solo toca la manija estando casi pegado a la puerta; a un metro se queda a medio camino. Lo del suelo no se alcanza de pie: haría falta doblar las rodillas y bajar el cuerpo, que este gesto no hace.
- **Solo dibujo.** La inclinación del tronco (hasta 21 cm en la cabeza, durante 0,6 a 0,8 s) no la conoce el servidor: las zonas de impacto siguen donde estaban.
- Pruebas: `manoToca` (nueva). Pasan `tpInteract`, `viewmodelInteract`, `fpInteract` e `interactTimeline`. **Sin ver en pantalla:** solo medido.

## Manos en el borde al saltar (27 de diciembre de 2026)

Primer paso de usar más cinemática inversa en las animaciones. Al saltar con los clips de Meshy las manos seguían al clip, hecho para un muro de 1,4 m, sin mirar dónde estaba el borde.

- **El borde de verdad** (`findVaultLedge` en `shared/physics/vault.js`): el mismo obstáculo que elige el salto, sin exigir sitio para caer. La elección se sacó a `nearestVaultable`, que usan los dos. No ve los vehículos: el capó lo sigue animando su clip.
- **Las manos** (`applyLedgeHands` en `client/js/player/tpVault.js`): cada mano va al punto del borde más cercano a su hombro, con el peso que ya tenía cada salto (`handL`, `handR`). Si el brazo no llega, adelanta el hombro (`protractToReach`) y va estirado hacia el borde con menos peso; pasado 1,45 largos de brazo, se suelta y manda el clip. El avatar busca el borde una vez por salto, desde donde estaba el cuerpo justo antes (`setSoldierLedgeFinder`, lo conecta `main.js`).
- **Medido con el avatar de verdad en Node**, alto de la mano izquierda sobre el alféizar durante el salto: en una ventana de 1,01 m pasaba hasta 19 cm por encima y ahora hasta 11 (el objetivo es 5, la palma); en una de 1,19 m se metía 16 cm en el muro en la mitad del salto y ahora queda de 1 a 5 cm por encima (los primeros pasos, con el peso aún subiendo, sigue 14 cm por debajo).
- **Lo que no cambia.** Obstáculos de menos de ~0,75 m: el hombro pasa a más de 0,8 m y la mano no llega; sigue al clip, 45 a 85 cm por encima. Trepar (`VAULT_CLIMB`, rejas y ventanas altas): la simulación sube el cuerpo enseguida y el hombro queda de 0,5 a 1,1 m sobre el borde con un brazo de 0,46 m; las manos siguen a la pose de antes. Arreglar eso pide cambiar la trayectoria del cuerpo, no las manos.
- Pruebas: `manosBorde` (nueva; carga los 20 cuerpos, tarda). Pasan `vaultObstacles`, `parkourClips`, `soldierClips` y `puertasDiaNoche`. **Sin ver en pantalla:** solo medido.
- Siguiente en el orden acordado: mano en la puerta o el cofre al abrir, y luego mirar hacia donde se apunta (ese mueve cabeza y tronco: hay que cuidar las zonas de impacto del servidor).

## El espectador no veía lo mismo que el jugador (28 de diciembre de 2026)

Reporte del usuario: por el puente, un jugador veía piedras y él, que lo espectaba, no.

- **Causa.** Lo que se dibuja por cercanía (cantos rodados, espuma y pasto alto a 110 m; coberturas a 320 m; pasto y flores; detalle de los árboles; centro del mapa de sombras) se decidía con la posición del jugador local (`world.updateRenderBudget(localPlayer, …)` en `main.js`). Quien mira a otro tiene su jugador parado en otro sitio: el cuerpo donde murió o, si entró con la partida en curso, el punto fijo (40, 52, 0). A 52 m de altura, además, el pasto ni se generaba.
- **Arreglo** (`client/js/core/renderViewer.js`, `pickRenderViewer`): mirando a otro, el punto es el jugador que se sigue; en cámara libre, repetición de la muerte y vista del dron, la cámara; vivo, el propio jugador, como antes.
- **Comprobado con dos clientes** en el Cocora: el segundo entró con la partida en curso y siguió al primero, a 152 m de su propio punto. Los 7 bloques de piedras encendidos quedaron todos a menos de 97 m del espectado y a más de 111 m del punto del espectador, y había pasto. Prueba: `espectadorVeIgual`.
- **No es esto:** el mapa de los dos es el mismo (misma semilla, comprobada al entrar). Lo que sí puede seguir distinto entre dos jugadores es lo que depende de la calidad de cada equipo (con poca calidad el pasto y las piedras pequeñas se dibujan menos lejos).

## Viento de los árboles: el tronco quieto y las hojas moviéndose (27 de diciembre de 2026)

Reporte del usuario: en el Cocora los árboles se movían enteros, con toda la estructura. El viento desplazaba cada vértice en proporción a su altura (`createWindFoliageMaterial`), así que el árbol se inclinaba como un bloque, tronco incluido: medio metro en la punta de un árbol de 16 m.

- **Pesos por vértice** (`client/js/world/treeSway.js`, atributo `aSway` que hornea `unityNature.js` en el modelo y en su versión lejana): cuánto tiembla como hoja (0 a 1) y cuánto se dobla con la racha (metros de «altura», con el cuadrado de la altura desde donde el tronco cede: la base no se mueve).
- **Qué es hoja en cada especie.** Los modelos traen una sola malla y una sola textura, así que no hay piezas separadas. Árbol de selva y de niebla: las tarjetas que usan la mitad de abajo del atlas (v > 0,5), la misma regla de `treeCrown.js`. Palmas y plátano: la copa empieza a una altura fija y lo que se aleja del eje es hoja. Guadua: hojas a todo lo alto.
- **Cuánto cede el tronco** (`TREE_SWAY`): árbol de selva y de niebla, nada hasta el 40-45 % de la altura y arriba un 22 % del vaivén de antes; palma de cera, cimbrea desde el pie (50 %); palma de selva, desde el 10 % (50 %); guadua, entera desde el pie (85 %); plátano, desde el 15 % (45 %).
- **Sombreador** (variante `-sway` de `createWindFoliageMaterial` en `materials.js`, `uLeafAmp`): las hojas tiemblan cada una con su fase, hasta 11 cm en los árboles altos y 7 en el plátano. Es un programa nuevo; se crea con los prototipos, antes del precalentado. Arbustos, cafetos, pasto y helechos siguen con el viento de siempre (en una mata baja inclinarse desde el pie es lo correcto).
- **Visto en una partida** (práctica, Cocora, calidad alta): dos fotogramas con el viento en momentos distintos y su diferencia. En el árbol de selva el tronco no cambia y las hojas sí; en la palma de cera el tronco cede a lo largo y el penacho se mueve; la guadua se dobla entera. Sin errores de sombreador. No se vio en movimiento continuo (el navegador de prueba va a pocos FPS).
- **Sin tocar.** Los árboles del Malecón, los frutales y los procedurales de respaldo usan otro material. La sombra de los árboles no sigue al viento (ya era así).
- Pruebas: `vientoArboles` (nueva; carga los modelos de verdad). Pasan `copasLejanas`, `fruitTrees` y `gpuWarmUp`.

## Segundo salto en el aire, con impulso (27 de diciembre de 2026)

Pedido del usuario: que el segundo salto sea un impulso más fuerte y más alto que el normal, con su animación. No existía un segundo salto en el aire (solo el salto encadenado al aterrizar); el usuario confirmó que quería el del aire.

- **Física** (`shared/physics/playerController.js`, `MOVEMENT_CONFIG.airJumpVelocity`): Espacio otra vez en el aire pone la velocidad vertical en 9,4 m/s (el salto normal, 7,6). Sube 2,0 m desde donde se pulsa frente a 1,3 m del normal; entre los dos, unos 3,3 m sobre el suelo, por debajo de los 4,5 m desde los que la caída quita vida. Además empuja 1,6 m/s hacia donde va la palanca, sin pasar de la velocidad de esprint.
- **Una vez por vuelo** (`airJumpUsed`, en `PREDICTION_CARRY_FIELDS`): se recupera al tocar el suelo o el agua. No sale en plancha, cuerpo a tierra ni saltando un obstáculo.
- **No pisa lo que ya había.** El paracaídas a mano (caída de 6 m con 5 m libres) se decide antes. Cayendo a menos de 0,45 m del suelo el pulso no lo gasta: ese es el salto encadenado, que sigue igual.
- **Gesto en tercera persona** (`client/js/player/airBoost.js`): el cuerpo se recoge (rodillas al pecho, tronco adelante) y enseguida patea hacia abajo y se arquea, medio segundo, encima de la pose de salto. No viaja por la red: cada avatar lo arranca al ver subir de golpe su velocidad vertical en el aire (contra lo más bajo de los últimos 0,15 s, porque la de los demás llega suavizada). La patada deshace las rodillas dobladas de la pose de salto (`KICK`): medido en Práctica, el pie pasa de 18 cm bajo la cadera (recogido) a unos 70 cm (estirado; de pie son unos 80).
- **Para quien salta:** el sonido de salto fuerte y un aro claro que se abre bajo los pies (`spawnAirJumpPuff` en `world/effects.js`, pedido desde `controller.js`). No es el polvo de la barrida: en el aire no se distinguía. Las partículas suben detrás del jugador; quietas quedaban fuera de la pantalla a la décima de segundo.
- **Medido con el avatar en Node:** a los 0,1 s del segundo salto la cadera queda más de 18 cm más cerca de los pies que en una caída normal; a los 0,3 s las piernas ya están estiradas.
- **Lo que no tiene.** Los bots no lo usan. Los demás no oyen el sonido ni ven el polvo, solo el gesto. En primera persona no hay gesto propio de manos ni de cámara: se nota por la subida. La zona de impacto en el aire es la de siempre (`air`): durante el cuarto de segundo de piernas recogidas no las sigue.
- **Cambia el juego:** con 3,3 m se llega a techos bajos, muros y ventanas altas que antes pedían trepar. **Hay que reiniciar el servidor.**
- Pruebas: `dobleSalto` (física) e `impulsoSalto` (gesto).
- **Servidor de Rust** (28 de diciembre): `air_jump_used` y `air_jumped` en `cocora-sim`, la regla en `jugador.rs` y el puente (`puente.rs`, `wasmSim.js`). Los vectores del movimiento se regeneraron con Node.

## Disparar corriendo en el servidor de Rust (28 de diciembre de 2026)

Tras disparar un arma de fuego no se esprinta durante 0,4 s: el arma sube y se sigue al trote. El cliente lo marca en cada paso con el botón `FIRE_HOLD` (bit 8), así que la predicción y el servidor simulan lo mismo.

- `shared/`: botón, `sprintFireHoldSec` y el corte del esprint en `stepPlayer`. Cliente: `controller.js`, `weapons.js`, `tpCarry.js` y `soldierAvatar.js`.
- Rust: el mismo corte en `cocora-sim/src/jugador.rs` y la máscara de botones de `cocora-server/src/limpieza.rs`, de `0xff` a `0x1ff`, con su prueba.
- El recorrido de prueba del movimiento (`tools/rust/recorridoSim.mjs` y `recorrido.rs`) ahora también mantiene `FIRE_HOLD`.
- Prueba: `dispararCorriendo`.

**Ojo, por decidir:** el segundo salto pasa por encima de paredes y rejas que cerraban el paso (cabaña y cancha del Malecón, pabellón de cristal) y sube a contenedores sin trepar. Las pruebas `maleconEntradas` y `contenedores` comprueban ahora el salto desde el suelo, no el segundo.
## Personaje nuevo: Juan (28 de diciembre de 2026)

Archivos: `client/assets/models/characters/character_juan.glb`, `characterModels.js`, `shared/loadout.js`, `fpArmsOutfit.js`, pruebas `handRig`, `skinStretch` e `itemClip`.

- Hecho con el camino de `docs/PERSONAJES_3D.md`: foto de referencia, imagen de cuerpo completo en pose A (Meshy), modelo con topología inteligente y textura N1, 25 000 triángulos, esqueleto de Meshy, `build_meshy_character --mangas-anchas` y `fix_skin_weights`. Los archivos de trabajo están en `meshy_output/personaje-juan/` (no va a git).
- Sale en el selector con `bots: false`. Brazos de primera persona con manga azul marino.
- El abrigo largo tapa el muslo: el arma del muslo entra 6 cm (excepción `juan: { thigh: 7 }` en `itemClip.test.js`) y el límite de `skinStretch` para él es provisional.
- Pendiente: verlo en el juego en todas las posturas (correr, agacharse, nadar, bailar) y afinar la excepción.

## Personaje nuevo: Eduard (28 de diciembre de 2026)

Mismo camino que Andrés (`character_eduard.glb`, traje azul oscuro y corbata oscura, `bots: false`). Con la lista de ids del servidor ya horneada (`hornearReglas.mjs`). Su límite de `skinStretch` es provisional.

## Personaje nuevo: Andrés (28 de diciembre de 2026)

Mismo camino que Juan (`character_andres.glb`, `characterModels.js`, `loadout.js`, `fpArmsOutfit.js`, pruebas `handRig` y `skinStretch`). Traje gris de tres piezas, corbata azul, `bots: false`. Su límite de `skinStretch` es provisional y falta verlo en el juego en todas las posturas.

## Manos a puños en primera persona (25 de diciembre de 2026)

Archivos: `viewmodel.js`, `fpGripPoses.js`, `handGrip.js`, `hud.js`. Se probó también una música sintetizada para los bailes y se quitó a pedido: los bailes siguen sin sonido.

- Antes la mano derecha seguía al arma invisible, que va inclinada: salía de lado, 8 cm más baja que la izquierda, y la izquierda usaba la pose de apoyo del revólver, que no es un puño.
- Ahora los dos puños van en guardia en el espacio de la cámara, uno espejo del otro (`HANDS_LEFT_GUARD`, `HANDS_RIGHT_GUARD`), con el antebrazo subiendo y la palma hacia dentro. Al pegar, el puño sale al frente y gira hasta quedar con la palma abajo (`HANDS_*_AXES`); el remate se echa atrás antes (`HANDS_RIGHT_WIND`).
- Pose de dedos nueva `punch`: el puño de los mandos apretado más allá del agarre; la izquierda es la derecha reflejada. También en `handGrip.js` para los brazos del soldado.
- El HUD muestra un puño en vez del machete cuando se va a puños.
- Medido en el juego: muñecas en (±0,16; −0,16; −0,38) en guardia y en (±0,03; −0,09; −0,74) en el golpe. Visto solo con el navegador de pruebas a 1 FPS: el movimiento a velocidad normal no se ha visto.
- En tercera persona no se cambió nada.

## Registro de errores: sin falsas alarmas al recargar a mitad de carga (25 de diciembre de 2026)

- **Qué se veía en `logs/`:** ráfagas de 15 a 20 «THREE.GLTFLoader: Couldn't load texture blob:…» en el mismo segundo, de un jugador «sin nombre» y sin datos de partida. 100 entradas entre el 19, el 23 y el 25 de diciembre; 99 del navegador integrado de las pruebas y una de Edge.
- **Causa:** recargar, cerrar o ir a otra dirección con la página a medio cargar. El navegador corta las descargas en curso, cada textura de un GLB que estaba llegando falla y `errorLog.js` lo avisaba antes de irse. Reproducido recargando a propósito durante la carga: una de seis recargas dejó la ráfaga de 19. Nadie se queda sin texturas: la página ya se estaba yendo.
- **Arreglo** (`client/js/core/errorLog.js`): desde `beforeunload` o `pagehide`, y durante `LEAVING_MS` (4 s), los avisos de tipo «error» no se mandan. Si al final no se sale, vuelven a mandarse; volver por la caché de páginas (`pageshow`) los reanuda en el acto. Los congelamientos y los cierres de golpe no cambian.
- Comprobado: 15 recargas a mitad de carga sin una sola entrada nueva, y un `console.error` normal sigue llegando al registro. Prueba en `test/clientErrors.test.js`.

## Aviso de servidor con código viejo (25 de diciembre de 2026)

El 25 a las 12:11 un jugador tuvo `RangeError: Offset is outside the bounds of the DataView` en `unpackDeltaRows`. Causa: el servidor llevaba abierto desde antes de que `hp` y `mag` salieran de `PLAYER_HOT_COLUMNS`; él seguía empaquetando con las columnas de antes y el navegador, que recibe el archivo del disco, leía con las nuevas. La versión (`buildId`) no lo detecta porque se calcula al arrancar y la página adopta la que le diga el servidor. Se arregla reiniciando.

- `watchSharedCode` (`server/buildId.js`) compara `shared/` del disco con el del arranque cada 20 s, sin detener el tick. Si cambió, el servidor lo escribe en la consola (`[versión] …`), `/health` trae `staleCode: true` y quien entra ve el aviso «El servidor quedó con código viejo».
- No recarga ni reinicia nada: solo avisa. Los cambios de `client/` no cuentan, se arreglan recargando la página.
- Prueba: `node --test test/codigoViejo.test.js`.

## Paracaídas nuevos, todos por código: tres de tela rehechos y cuatro cómicos (25 de diciembre de 2026)

- **Los tres de tela, rehechos.** Los GLB de Meshy tenían la textura revuelta (el mapeado se dañó al reducirlos), la campana dentada y las cuerdas rotas: no se arreglaban cambiando la textura. Se borraron de `client/assets/models/parachutes/` y ahora son modelos por código con los mismos ids, así que nada cambia en perfiles guardados, bots ni paquetes aéreos: **Militar oliva** (campana redonda de 16 gajos en dos tonos, con cintas en las costuras y chimenea), **Táctico comando** (ala negra de nueve celdas con el centro oliva y estabilizadores) y **Suministro aéreo** (campana de carga de 12 gajos naranja y blanco).
- **Cuatro cómicos** en el selector de la sala: **Bolsas de basura** (campana de retazos de bolsa pegados con cinta, con cuerdas de pita), **Sombrilla** (negra, de mango curvo, sostenida por encima de la cabeza), **Globos** (un racimo de 17 de colores, con sus hilos a las manos) y **Bicicleta voladora** (una BMX roja con canasta; el personaje cae montado en ella).
- Todos salen de `client/js/player/parachuteBuilders.js`: sin GLB ni descargas, una o dos mallas por paracaídas con el color por vértice (solo las bolsas llevan textura, un lienzo dibujado una vez), y geometría y materiales compartidos entre copias. `parachuteModel.js` ya no carga nada: arma cada plantilla la primera vez que se pide.
- Ids en `PARACHUTE_CLOTH_STYLES` (antes `PARACHUTE_GLB_STYLES`) y `PARACHUTE_FUN_STYLES` (`shared/map/openingStyles.js`); opciones en `PARACHUTE_OPTIONS` (`shared/loadout.js`). «Automático» y los paquetes aéreos reparten solo los de tela; a los bots sí les puede tocar uno cómico.
- Solo cambia lo que se ve: todos caen igual de rápido.
- **El servidor valida el paracaídas elegido** (`sanitizeLoadout`). Uno que arrancó antes de este cambio no conoce los ids nuevos y los convierte en «Automático»: hay que reiniciarlo. Así pasó al probarlo: en la sala salían las tarjetas nuevas y en la partida, los viejos.
- `tools/import_ventanas_puertas_paracaidas.mjs` ya no genera los GLB de paracaídas salvo con `--with-parachutes`.
- Pruebas: `node --test test/paracaidasComicos.test.js` y `test/ventanasPuertasParacaidas.test.js`. Vistos los siete en la sala (retratos) y en el personaje durante la caída.
- **Cada cómico se lleva a su manera** (`soldierAvatar.js`, sección del paracaídas abierto; los datos vienen en `userData` de cada modelo):
  - **Sombrilla y globos, en una mano.** La derecha va al mango (`userData.grip.right`) y la izquierda baja suelta junto a la cadera. El modelo quedó corrido a esa mano.
  - **Bicicleta, montado.** Sentado en el sillín, manos en los puños y pies en los pedales por IK. Pedalea solo al avanzar (W); sin avanzar va en punto muerto con las ruedas girando. El manillar, la horquilla, la canasta y la rueda delantera giran hacia donde se vira (A y D; `bikeSteerAngle`). Para eso la bicicleta tiene piezas con nombre (`bikeSteer`, `bikeCrank`, `bikePedalL/R`, `bikeWheelF/R`) y copia el giro del cuerpo (`flight`) para inclinarse con él. Cuelga de la raíz del avatar y no de `flight`: lo que cuelga del cuerpo solo se actualiza con cada pose nueva (`avatarMatrices.js`) y, en jugadores lejanos, se vería a tirones.
  - **Los globos se balancean.** El racimo va en tres grupos (`balloonSway0..2`, en `userData.sway`) que giran sobre el nudo del puño: cada uno se mece a su ritmo y todos se quedan atrás al avanzar y hacia el lado contrario al virar (`swayAngles`).
  - Los de tela y el de bolsas siguen con las dos manos en los elevadores.
- Comprobado en la caída con una cámara de depuración (frente, lado y espalda): pose de ciclista, pedaleo al avanzar, sombrilla y globos en una mano. El sentido del manillar, medido en vivo (con D la rueda apunta a la derecha; con A, a la izquierda) y fijado por una prueba.
- **Sin hacer:** En primera persona la copia del paracaídas (`fpCanopy`) no anima los pedales, la dirección ni el balanceo de los globos. El avatar de respaldo (sin modelo de soldado) no tiene estas poses. El de bolsas tiene la cinta en cuadrícula muy regular.

## Red: la vida, el cargador, el chaleco y el escudo de un rival solo llegan de cerca (25 de diciembre de 2026)

Antes el `world_tick`, que es el mismo para toda la sala, llevaba la vida, el cargador, el chaleco y el escudo de todos: el navegador de cada jugador conocía los de rivales al otro lado del mapa. La posición de todos sigue viajando a todos; esto es solo esos cuatro datos.

- **Chaleco y escudo.** `armor` salió de `PLAYER_COLD_FIELDS` y va con la vida. `shield` sigue en el tick, pero para toda la sala solo dice si lo lleva (`SHIELD_MAX` o 0), porque el escudo se dibuja en el cuerpo; lo que le queda va con la vida y en el cliente pisa ese valor. A un rival lejano el escudo se le ve siempre como nuevo.
- **Fuera del tick.** `hp` y `mag` salieron de `PLAYER_HOT_FIELDS` y de `serializePlayers` (tampoco van en `game_started` ni en `resumed`). Ahora son `PLAYER_NEAR_FIELDS` (`shared/snapshotCodec.js`).
- **A cada jugador lo suyo.** Mensaje nuevo `S2C.NEAR_STATE`: `{ id: [hp, mag, armor, shield] }`, la lista entera y solo cuando cambia. La arma `nearStateOf` y la envía `sendSelfStates` (`server/gameRoom.js`), justo antes del tick.
- **Quién recibe la de quién** (`seesVitals`): la propia, la de su bando, la de rivales a menos de 40 m (`NEAR_STATE_RADIUS`) de su cuerpo o del dron que maneja, y, muerto u observando, la de todos. La placa del rival se ve hasta 25 m, así que en pantalla no cambia nada.
- **Avisos.** `PLAYER_DAMAGED` lleva `hp`, `armor`, `shield` (y `hpBefore`, nuevo) solo a quien pegó, al herido y a quien puede verla; los demás reciben el golpe sin la vida (`emitHidingVitals`). `PLAYER_ELIMINATED` lleva `killerHp` solo al caído, para «Vida que le quedó».
- **Cliente.** `WorldTickDecoder.setNear` / `applyNear` juntan lo recibido con cada fila; quien no está en la lista llega sin `hp` ni `mag` y el avatar conserva lo último conocido (`network.js`).
- **Lo que cambia a la vista:** la recarga de un rival a más de 40 m se anima siempre como recarga en vacío, porque ya no se sabe cuántas balas le quedaban.
- **Medido** con 32 participantes en el Cocora: el tick pesa lo mismo (1,07 KB) y `near_state` suma menos de 0,1 KB/s por jugador.
- Pruebas: `node --test test/vidaCercana.test.js test/snapshotCodec.test.js`. Probado además con dos clientes por WebSocket contra un servidor aparte; no se pudo ver en el navegador (la app estaba en segundo plano).
- **Al actualizar hay que reiniciar el servidor:** el cliente nuevo no entiende el tick de un servidor que arrancó antes del cambio.
- **Sin hacer:** la posición de todos sigue viajando a toda la sala. El HUD del espectador no muestra el chaleco ni el escudo de quien se sigue (ya era así: la lista de jugadores a seguir que arma `main.js` no los pasa).

## Cuerpo a cuerpo: cadena de tres golpes, puños y lanzar el arma blanca (25 de diciembre de 2026)

- **Cadena de tres golpes.** Cada golpe dado antes de 1 s desde el anterior sube un paso; el tercero es el remate (más daño y más espera) y después vuelve al primero. Con hoja: 38, 42 y 61 (tajo, tajo y estocada). Las reglas están en `shared/melee.js` y el servidor las aplica en `executeAuthoritativeShot` (`combat.js`); `SHOT_FIRED` lleva `combo` (0, 1 o 2) para que los demás animen ese golpe.
- **Puños.** Con el arma blanca en la mano, la tecla 1 la guarda y la vuelve a sacar. A puños: 14, 14 y 30 (izquierda, derecha y derechazo), más rápidos y de menos alcance. En la red es `weaponSkins.fists = 'punos'` (`MELEE_HANDS`), que no está en el catálogo de variantes: no sale de botín ni en la armería.
- **Lanzar el arma.** Con machete o cuchillo, mantener el clic derecho la prepara y soltarlo la lanza hacia la mira (un toque corto no). Vuela en parábola (27 m/s), hace 70 de daño (85 el machete; ×1,6 a la cabeza) y queda en el suelo como botín. Quien la lanzó va a puños y la recoge al pasar por encima. Servidor en `server/room/melee.js`; el modelo que vuela, en `client/js/world/thrownBlades.js`.
- **Animación en las dos vistas.** Primera persona: los packs de cuchillo usan sus clips en el orden de la cadena (`combo` en `fpMelee.js`); los puños y el gesto de lanzar van por código en `viewmodel.js`. Tercera persona: tajo, hachazo y estocada con hoja; izquierda, derecha y derechazo con preparación (`Boxing_Guard_Prep_Straight_Punch`, que salió de `UNUSED_CLIPS`) a puños; el lanzamiento usa `throw_overhand`.
- **El remate empuja.** Si el tercer golpe le llega (`hitSeq` del golpeado, que sube en `damagePlayer`: sirve también con el muñeco de práctica, que recupera la vida al instante), el golpeado sale despedido alejándose de quien pega: 11 m/s con hoja y 8 m/s a puños, que la fricción del suelo frena en algo más de un metro. A un jugador se le suma a `vx`/`vz` en el servidor (`knockBack` en `server/room/melee.js`): lo mueve `stepPlayer` y su cliente lo reproduce al reconciliar, sin mensaje nuevo. A bots y muñecos los desliza `updateKnockbacks`, sin cruzar paredes ni tirarlos por un borde. No empuja a abatidos, cuerpo a tierra, nadando, trepando ni en vehículo.
- Prueba: `node --test test/melee.test.js`. Probado en la Práctica en las dos vistas; el empuje, medido contra un muñeco: 1,24 m con hoja y 0,88 m a puños, en menos de 0,6 s.
- **Sin hacer:** el remate a puños es un derechazo y no una patada (en primera persona no hay pierna que mostrar); en el celular no hay botón para guardar el arma ni para lanzarla; los bots no lanzan ni van a puños; el icono del arma en el HUD sigue siendo el machete a puños; el arma clavada se ve un par de segundos y lo que se recoge es el botín del suelo.

## Móvil: botones compactos, con forma por grupo (25 de diciembre de 2026)

Los botones tapaban el 19 % de la pantalla a pie y llegaban hasta el centro, sobre el personaje. La disposición de fábrica cambió (`TOUCH_BUTTONS` en `core/touchLogic.js`); medidas en px de diseño, 667 × 375.

- **Tamaño y lugar:** Disparar baja de 84 a 70 y los demás quedan entre 40 y 46. Lo del pulgar derecho queda en el 40 % derecho de la pantalla y por debajo del 40 % de arriba (hay prueba). Lo que está siempre a la vista tapa el 7,5 %; con Recargar, Usar, Curarse y Granada, el 10,9 %.
- **Forma por grupo** (`mobile.css`, por `data-btn`): círculo para Disparar y Apuntar (con aro), flecha arriba o abajo para Saltar, Agacharse y los Subir y Bajar de helicóptero, dron y espectador, esquina cortada para el equipo, y placa baja para la fila de arriba (`plate: true`). El tamaño por forma sale de `buttonSize`, que usan el juego, el editor y la prueba.
- **Fila de arriba:** Menú, Chat, Marcar, Bailes, Vista y Hombro. La placa se dibuja a tres cuartos de alto, pero su zona de toque mide 40: la prueba de siempre exige ese mínimo en todos los botones.
- **Translúcidos:** el fondo del botón pasa de 0,82 a 0,5 de opacidad; el icono no cambia.
- **Solo cuando hacen falta:** Recargar con el cargador incompleto (`NEED.reload`) y Curarse herido y con venda o botiquín (`NEED.heal`). Curarse es un botón nuevo que usa el botiquín si faltan más de 30 de vida o no hay vendas, y la venda si no (`healChoice`).
- **Al disparar** (`tc-combat`): todo menos Disparar, Apuntar, Saltar y Agacharse baja a 0,22 de opacidad. Sigue funcionando.
- **Fuera de fábrica:** Tumbarse, Machete, Venda y Botiquín (`OFF_BY_DEFAULT`); se vuelven a poner en el editor. A quien tenía la disposición guardada (`v: 1`) se le ocultan esos cuatro al cargar, salvo los que ya había tocado; sus botones movidos se quedan donde los puso.
- **Otros modos:** el disparo es el mismo botón en vehículo armado y Halcón, así que se movieron Asiento, Turbo y los tres del Halcón (Arma, Zoom, Fijar) para no taparse. Conducir, helicóptero, Atlas y espectador conservan sus posiciones.
- **Error corregido:** `touchControls.js` usaba el botón `vAim`, que se fue con los vehículos armados. Cada vez que se apuntaba o se dejaba de apuntar en el móvil saltaba un error y se perdía el resto de ese fotograma de los controles.
- Pruebas: `touchLogic` (30), `deteccionMovil` y `miradaTactil` pasan. Visto en Práctica a 740 × 360 con `?movil=1`: la disposición, Recargar al gastar balas, el atenuado y apuntar sin errores. Falta un teléfono de verdad: sobre todo si 40–46 resulta pequeño para el dedo, y los modos de vehículo, Halcón y Curarse, que no se vieron en pantalla.

## Móvil: Novedades y Cuenta en el teléfono, guía de controles y fijar con el Halcón (25 de diciembre de 2026)

Revisión de lo que está sin subir (cuentas, novedades, muertes según el tiro, casas voladas, contenedores HD) con `?movil=1` a 740 × 360 y 568 × 320, en un servidor aparte (`PORT=3100`, `DATA_DIR` fuera de `datos/`).

- **Lo que estaba mal en el teléfono y se corrigió:**
  - Panel Cuenta: no cabía (418 px de contenido en 343) y el campo para escribir el código quedaba cortado abajo, donde lo tapa el teclado. En el móvil va en dos columnas (`mobile.css`): código a la izquierda, recuperar a la derecha. A 568 × 320 aún se desplaza 27 px.
  - Botón Copiar del código: por la red local la página no es https y el portapapeles no está. Ahora, si falla, selecciona el código y lo copia con `execCommand` (`accountPanel.js`); el código también se puede seleccionar con el dedo (`.lb-account-code` en `editable` de `core/mobile.js`).
  - Con Novedades y Cuenta en la fila de arriba, a 568 px de ancho el botón de cambiar el nombre quedaba recortado. Por debajo de 680 px los tres botones van más estrechos y se oculta la barra de experiencia.
  - Novedades: la lista se desplaza con el dedo sin arrastrar el fondo, y las entradas van más compactas.
- **Lo demás no tocaba el móvil:** las muertes según el tiro, las casas y los contenedores no cambian pantallas; el «atrás» del teléfono cierra Novedades y Cuenta porque usan `.lb-drawer-close`.
- **Guía de la primera partida** (`touchControls.js`, `guideFinished` en `touchLogic.js`): la primera vez que se está a pie sale el nombre bajo cada botón y dos avisos, «Muévete» sobre el joystick y «Mira» bajo la fila de arriba. Cada aviso se va al hacer lo que dice; todo se va a los 12 s si ya se movió y miró, o a los 40 s. No recibe toques. Se guarda en `cocora.touchGuia.v1`. En Ajustes → Táctil hay «Mostrar el nombre de cada botón» (`layout.labels`) y «Ver otra vez la guía de controles».
- **Avisos del avión, la caída y el paracaídas** (`hud.js`, `touchUi`): en el móvil decían `[ESPACIO] o [F] Saltar`. Ahora nombran el botón: «Toca SALTAR para lanzarte», «Toca PARACAÍDAS», «Planea con el joystick».
- **Botón Fijar del Halcón** (`dLock` en `TOUCH_BUTTONS`): es el clic derecho (`toggleLock`); queda encendido mientras hay un punto fijado y con él Disparar hace la ráfaga. Sin probar en partida: solo con las pruebas (no se tapa con los otros botones y su acción es `{ fire: 2 }`).
- Pruebas: `touchLogic` (27), `novedades`, `cuentas`, `muertes`, `contenedoresHd`, `fincasDestructibles`, `connections` y `soldierClips` pasan. No se corrió `npm run check` completo.
- Visto en el panel del navegador a 4–12 FPS, no en un teléfono: falta probar el teclado en pantalla sobre el panel Cuenta y el copiado en un Android y un iPhone.

## Casas voladas: piso entero y escombros limpios (25 de diciembre de 2026)

- La base de cada casa destructible (piso y zócalo, hasta `dhBaseTop` en `shared/map/destructibleHouses.js`) ya no se destruye. Antes, al caer un fragmento de la planta baja se iba también su pedazo de piso y quedaba un hueco hasta la tierra junto al piso sano.
- En la colisión, cada caja se corta a la altura del piso: lo de abajo queda como caja fija (`meta.base`) y lo de arriba sigue en su fragmento. En el cliente la malla se corta a la misma altura y la base va en una celda aparte (`BASE_CELL`) que nunca se borra.
- Los trozos de la malla de la casa (láminas y astillas con textura) vuelan con la explosión y se deshacen al tocar el piso. Antes se quedaban acostados unos sobre otros, tapaban el piso y parpadeaban. En el piso quedan solo los cascotes cuadrados, algunos más que antes (5 a 8 por fragmento).
- A quien entra con la partida empezada ya no se le arman esos trozos: solo los cascotes.
- La huella del mapa (`test/fixtures/mapFingerprint.golden.json`) cambió en `colliders` y `destructibleHouses`; el botín y lo demás quedaron igual. Prueba nueva en `test/fincasDestructibles.test.js`: de una casa derrumbada solo queda la base, con colisión.
- Visto en Práctica moviendo la cámara por la consola del navegador, con el panel a 1–2 FPS. Falta verlo jugando con explosivos de verdad. En la huella de algunos muros queda un parpadeo fino donde la tapa de abajo del muro coincide con el piso.

## Cuentas de los jugadores en SQLite (25 de diciembre de 2026)

- El servidor guarda una cuenta por navegador en `datos/cuentas.db` (`server/accounts.js`, con `node:sqlite`; `DATA_DIR` para otra carpeta, `ACCOUNTS=0` las apaga). Una tabla `cuentas` con fechas, IP de la última entrada y una columna JSON: apodo, estadísticas, equipamiento, apariencias de armas y última novedad vista.
- No hay usuario ni contraseña. El navegador crea un código al azar (`cocora.cuenta`, `client/js/net/account.js`) y lo manda en `JOIN_LOBBY`. La base guarda la huella SHA-256 del código, no el código. La IP es solo un dato: no identifica la cuenta.
- Migración única: a una cuenta nueva el servidor le responde `ACCOUNT` con `needsImport` y el navegador sube lo que tenía (`ACCOUNT_IMPORT`), con topes. Una segunda subida se ignora.
- Desde ahí manda el servidor: suma partida, bajas y victoria a cada humano al anunciar el fin de partida (`onGameOver` en `announceGameOver`) y le manda el total, que pisa la copia del navegador. El equipamiento, las apariencias y el apodo se guardan al cambiarlos.
- La ventana de novedades avisa a la cuenta lo visto (`ACCOUNT_NEWS_SEEN`).
- Con un Node anterior al 22.5 no hay `node:sqlite`: el servidor lo avisa y se juega como antes, con lo del navegador. El servidor de escritorio guarda la base junto a sus ajustes.
- Código de recuperación (botón «Cuenta» del lobby, `client/js/ui/accountPanel.js`): el jugador pide un código de 16 caracteres, que se muestra una sola vez; la base guarda su huella y generar otro anula el anterior. Al escribirlo en otro navegador (`ACCOUNT_RECOVER`), ese navegador queda enlazado a la cuenta (tabla `accesos`), copia sus datos (estadísticas, apodo, equipamiento, apariencias y novedades vistas) y recarga. Tras 8 códigos fallados, esa IP espera 10 minutos.
- Pruebas en `test/cuentas.test.js`. Visto en el navegador con un servidor aparte: migró una vez, y unas estadísticas cambiadas a mano en el navegador volvieron a las del servidor al entrar. No se jugó una partida entera con la cuenta puesta: la suma al terminar está cubierta solo por la prueba.

## Ventana de novedades al entrar (25 de diciembre de 2026)

- El lobby abre sola una ventana con lo que cambió desde la última vez que el jugador entró. Las entradas están en `client/novedades.json` (la más nueva arriba, con el `id` más alto) y la ventana es `client/js/ui/novedades.js`.
- El navegador guarda el `id` de la última entrada vista (`cocora.novedades.vista`) al cerrar la ventana. Quien entra por primera vez no la ve; quien ya jugaba (tiene apodo guardado) y nunca la había visto recibe las últimas 4.
- Botón «Novedades» arriba, junto a «Sala», para volver a abrirla; lleva un punto amarillo mientras hay algo sin ver.
- Entradas cargadas: la portada nueva, la locomoción en 8 direcciones con los puentes para carros, y lo que está sin subir (fauna que reacciona, modelos nuevos de fauna, nitidez a lo lejos y mapas más livianos). El visor de casas no va: no lo ve el jugador.
- Regla nueva en `CLAUDE.md`: cada cambio que note un jugador se carga en `novedades.json`. Prueba en `test/novedades.test.js`.
- Lo visto se guarda en el navegador y, con cuenta, también en el servidor.

## Visor de Casas 3D y guía de creación modular (25 de diciembre de 2026)

- Se agregó el visor local `tools/visor_casas.mjs` + `tools/visor_casas.html` (`npm run visor:casas`, puerto 3333 por defecto) para inspeccionar todas las casas de `Modelos 3D/Elementos 3D/Casas 3D` (tanto las integradas como las marcadas con `NO_INCLUIR`), probar destrucción por piezas (disparo, bomba, vista explotada, escala 2 m), comparar código fuente vs `.glb` horneado, editar `casa.json`, alternar `NO_INCLUIR` y ejecutar `npm run casas` directo desde la interfaz.
- Se guardó el proyecto de referencia `modular-colonial-house-model` en `Modelos 3D/Elementos 3D/Casas 3D/modular-colonial-house-model` con `NO_INCLUIR` para mantenerlo en el proyecto sin cargarlo al juego.
- Se documentó el flujo completo de creación de casas modulares destructibles en `docs/CREAR_CASAS_3D.md` (enlazado desde `docs/CASAS_3D.md`).

## La fauna reacciona a la cercanía y al ruido (25 de diciembre de 2026)

- Antes un animal solo reaccionaba si le disparaban. Ahora nota al jugador a pie más cercano (cada 300 ms) y oye los disparos sin silenciador y las explosiones (`server/room/wildlife.js`).
- Oso y jaguar: a 20 y 26 m se detienen y miran al jugador (postura `alert`); si se queda ahí 4,5 y 3 s, o se acerca a menos de 8 y 11 m, lo embisten. Un disparo a menos de 28 y 35 m los manda contra quien disparó; más lejos, hasta 60 y 70 m, solo los alerta.
- Chigüiro: mira desde 16 m, huye a 9 m y con cualquier disparo que oiga (80 m).
- Danta de páramo, especie nueva (`tapir`, 130 de vida, 14 de daño): huye del ruido, pero embiste 9 s si se le acercan a menos de 5 m o la hieren. Ocupa uno de cada tres sitios de chigüiro; el generador del mapa no cambió.
- Agachado, el jugador se puede acercar a la mitad de esas distancias. Una explosión se oye al doble. Un animal que ya persigue a alguien no cambia de presa. El cóndor abre su vuelo con el ruido.
- Las distancias están por especie en `WILDLIFE_TYPES` (`shared/config.js`). Pruebas en `test/faunaReacciones.test.js`.
- La postura de alerta usa el clip de quieto mirando al jugador: no hay un clip propio de aviso (gruñido, erguirse). Falta probarlo en partida; los bots también provocan a los animales.

## Fauna con huesos de Meshy y nitidez a lo lejos (25 de diciembre de 2026)

- Jaguar, oso de anteojos, danta y chigüiro son modelos nuevos de Meshy con esqueleto de cuadrúpedo (33 a 44 huesos: columna, cuello, cola y patas de cuatro tramos) y cinco clips cada uno: caminar, correr, quieto y, según el animal, atacar, pastar o descansar. Archivos `client/assets/models/wildlife/<animal>_rig.glb` (400 a 670 KB).
- `wildlife.js` elige el clip según la postura que manda el servidor y los funde sin saltos. Al andar mezcla caminar y correr según la velocidad real y ajusta el ritmo para que las patas no patinen (la fauna camina a 2–3,4 m/s, entre los dos clips). Si la postura es de andar pero el animal está quieto, pasa a quieto.
- Se generan con `MESHY_API_KEY=… node tools/meshy_fauna.mjs "Modelos 3D/Fauna Meshy"` (guarda el avance y no vuelve a cobrar lo hecho; unos 50 créditos por animal) y se arman con `node tools/build_fauna.mjs "Modelos 3D/Fauna Meshy"`.
- El oso y el jaguar salieron de Meshy con el cuello torcido (la cabeza apuntaba 44° y 16° a un lado en todos los clips, también quietos): `NECK_FIX` en `wildlife.js` gira el modelo y los huesos del cuello sobre cada clip. Si se regenera un animal, hay que volver a medirlo de arriba y ajustar o quitar su entrada.
- El cóndor sigue igual: Meshy solo pone huesos a humanoides y cuadrúpedos. El esqueleto automático (`quadrupedRig.js`) queda para un modelo de cuatro patas sin huesos.
- El chigüiro salió con las patas más largas de lo real y de color muy naranja: con patas cortas Meshy no le reconocía el esqueleto. Los modelos viejos (`bear.glb`, `capybara.glb`, `tapir.glb`, `jaguar_meshy.glb`, `jaguar.glb`) ya no se cargan y siguen en la carpeta.
- Nitidez a lo lejos: la resolución interna de «alta» pasó de 0,85 a 1,0 (mínimo 0,7) y la de «media» de 0,75 a 0,85 (mínimo 0,65). Por debajo, hojas, barandas y bordes lejanos medían menos de un píxel. «Baja» y «mínima» no cambiaron. Cuesta FPS en equipos justos; el ajuste automático la sigue bajando hasta el mínimo si hace falta.
- Falta ver a los animales moviéndose en una partida real: se revisaron las poses en una página aparte y la elección de clips con animales de prueba, con el navegador en segundo plano.

## Nado en primera persona al ritmo de la tercera (25 de diciembre de 2026)

- Ritmo: los brazos de primera persona iban casi el doble de rápido que el cuerpo que ven los demás. Ahora duran lo mismo que los clips de tercera persona: brazada de 2,25 s (antes 1,25), 1,59 s nadando rápido (antes 0,86) y 3 s el bracear flotando (antes 1,33). `SWIM_STROKE_S`, `SWIM_FAST_RATE` y `SWIM_SCULL_S` en `fpSwim.js`.
- Altura: nadando en primera persona la vista usaba la altura de ojos de estar de pie, 0,40 m sobre el agua y 25 cm por encima de la cabeza del cuerpo. Ahora va a 0,25 m (`swimEyeHeight` en `camera.js`), a menos de 10 cm de la coronilla. La tercera persona no cambia.
- No baja hasta la cabeza (0,15 m): los parches de espuma del río flotan 9 cm sobre el agua y a esa altura quedaban a ras de la vista como una losa clara. Probado en una partida de Práctica en la laguna del Cocora; a 0,25 m solo asoma una esquina si se mira hacia abajo justo al pasar sobre un parche. Para bajar más habría que acercar la espuma al agua o desvanecerla cerca de la cámara.
- Salir del agua trepando ya coincidía (0,85 s y 0,80 s).
- Pruebas en `test/nadoIgual.test.js`. Capturas en `capturas/nado/`.

## Muertes según el tiro (25 de diciembre de 2026)

- Quien muere de pie o agachado por un golpe cae según de dónde vino: de frente se dobla y cae hacia delante, por la espalda cae de bruces, de lado cae hacia el otro lado, y un tiro a la cabeza por delante lo tumba de espaldas. Agachado y a la cabeza tiene la suya. Son siete caídas; antes había una sola.
- Los clips son las seis muertes del paquete «Rifle 8-Way Locomotion Pack» de Mixamo (`mx_death_*` en `soldier_loco8.anim.glb`, que pasa a pesar 534 KB). La del golpe desde la izquierda no viene: se saca en espejo de la de la derecha al cargar.
- El servidor no cambió: ya mandaba con cada daño de dónde vino (`from`) y si fue a la cabeza. El cliente lo anota (`setDeathHit`) y al morir elige la caída (`deathNodeFor` en `soldierClips.js`). Vale el último golpe si tiene menos de 1,5 s.
- Con el clip de siempre mueren los abatidos, quien está tendido, nadando, en el aire o en un vehículo, y las muertes sin golpe (caída, tormenta, ahogo).
- De paso, `mirrorClip` ya no deja el último fotograma igual al primero: en un clip de una sola pasada el cuerpo acababa otra vez de pie.
- Capturas: `node tools/capture_personajes.mjs capturas/muertes --poses muerte_frente,muerte_espalda,muerte_derecha,muerte_izquierda,muerte_cabeza`. Pruebas en `test/muertes.test.js`. Falta verlo en una partida; el arma sigue en la mano del caído, como antes.

## Agachado en 8 direcciones y zonas de impacto por dirección (25 de diciembre de 2026)

Hay que reiniciar el servidor para que valgan las zonas de impacto.

- Agachado, el personaje camina con un clip por dirección (los de «walk crouching» del mismo paquete de Mixamo). De lado el pie apoyado patinaba el 80 % de la velocidad del cuerpo; ahora del 3 al 7 %. De frente pasa del 14 al 11 % y hacia atrás del 12 al 17 %. Agachado en diagonal hacia delante a la izquierda patina más que antes (32 % frente a 14 %): ese clip del paquete es peor y no tiene sustituto. El reposo agachado es el de siempre, así que la cabeza no cambia de altura al parar.
- Costuras del paquete: entre frente-izquierda e izquierda, y entre atrás-derecha y derecha, sus clips pasan de pisar hacia delante a pisar hacia atrás, y mezclados se anulan (el pie patinaba un 80 %; solo se nota con palanca o al cambiar de dirección). Ahí se usa el clip más cercano y las piernas giran lo que falta, hasta 22° (`LOCO8_SEAMS`, `loco8SnapAzimuth` en `soldierClips.js`). Queda en 6 a 8 %.
- Zonas de impacto: los clips nuevos mueven la cabeza y el tronco según la dirección (corriendo de frente la cabeza va 13 cm más baja y 13 cm más adelante), y el servidor seguía con la postura de antes: caminando de frente, la piel fuera de zona había subido del 24 al 58 %, casi toda la cabeza. Ahora hay una postura por dirección al caminar de pie y agachado (`walk_f`, `crouchWalk_l`...), elegida con la velocidad y el rumbo del jugador (`moveDirKey` en `shared/hitbox.js`). Medido en el soldado base: 30 % fuera, con la cabeza en el 3 %; esprintando, 34 % (antes de todo esto, 55 %).
- Las cápsulas por dirección salen de `node tools/build_hitbox_loco8.mjs` -> `shared/hitboxLoco8.data.js`: pega cada cápsula del tronco al hueso que le toca y la lleva a cada dirección. Las piernas siguen siendo las de siempre; con la zancada más larga, los pies quedan fuera de zona al final del paso, como antes.
- Pruebas en `test/patinaje.test.js` y `test/hitbox.test.js`. Falta verlo en una partida.

## Locomoción en 8 direcciones, y auditoría frente a Fortnite (25 de diciembre de 2026)

- De pie, el personaje camina, corre y esprinta con un clip propio para cada dirección: al frente, atrás, a los lados y en diagonal (24 clips con fusil). Antes solo había clips de frente y las piernas se giraban hacia el avance.
- El pie apoyado patinaba el 51 % de la velocidad del cuerpo de frente y el 75 % de lado. Ahora entre el 4 y el 12 %; retroceder en diagonal a la derecha llega al 19 %. Medido en el personaje selva; la tabla está en `docs/AUDITORIA_NIVEL_FORTNITE.md`.
- Los clips son del paquete «Rifle 8-Way Locomotion Pack» de Mixamo, bajado con cuenta propia. `node tools/build_mixamo_loco.mjs "Rifle 8-Way Locomotion Pack"` escribe `client/assets/models/characters/soldier_loco8.anim.glb` (257 KB) y `client/js/player/loco8.data.js` (velocidad y dirección de cada clip). La carpeta del paquete está en `.gitignore`: los FBX originales no se suben.
- La mezcla es polar, por dirección y velocidad (`PolarBlendTree` en `soldierAnimGraph.js`): anillos de caminar, correr y esprintar. Al cambiar de lado gira poco a poco (`LOCO8_TURN_RATE`) en vez de saltar de un clip a su contrario.
- Si falta ese archivo, el juego usa caminar, trotar y esprintar de frente de la Universal Animation Library (`soldier_loco.anim.glb`, CC0); si falta también, los clips de antes.
- `node tools/medir_patinaje.mjs` mide el patinaje en 8 direcciones. `tools/capture_personajes.mjs` tiene posturas nuevas: `paso_izquierda`, `paso_derecha`, `retroceder` y `diagonal_atras`. Pruebas en `test/patinaje.test.js`.
- El límite de láminas de piel del paisa pasó de 65 a 70 (`test/skinStretch.test.js`): el borde del poncho se abre un poco más al caminar.
- `docs/AUDITORIA_NIVEL_FORTNITE.md`: qué falta en movimiento, animación y gráficos, y el orden de trabajo.
- El paquete trae además giros de 90°, sin conectar.

## Puentes del Cocora para carros (24 de diciembre de 2026)

- Los dos puentes del río dejan 4 m libres entre barandas (antes 1,70 el norte y 1,42 el sur). El carro más ancho, el Hummer, mide 2,2 m.
- El ensanche se hace al hornear (`npm run puentes`, opción `paso`): barandas, sogas y torres se corren hacia afuera sin deformarse y los tablones se alargan. Dibujo, choques, balas y tierra salen de ahí.
- El puente norte tenía peldaños de casi 80 cm en cada entrada que ningún carro subía: quedaron bajo tierra y el puente bajó 70 cm.
- Los 15–20 m de camino a cada lado quedan sin rocas ni árboles (`shared/map/props.js`). Por eso cambian de sitio parte de la vegetación y las rocas del mapa.
- Los 11 vehículos de tierra cruzan los dos puentes en ambos sentidos en la simulación. El Hummer roza la entrada del norte si va 70 cm corrido del centro.
- De paso, el cálculo de rayos de respaldo (`shared/physics/raycast.js`, sin Rapier) ya no choca con una roca que quedó por debajo del rayo.
- La prueba está en `test/puentesCarros.test.js`; se regeneró la huella de `mapFingerprint`. Falta probarlo en una partida.

## Árboles lejanos con su copa (24 de diciembre de 2026)

- El árbol de selva se veía pelado de lejos en todas las calidades y el de niebla en los teléfonos: sus versiones lejanas no tenían **ninguna** hoja. Las hojas son tarjetas sueltas desde el 23 de diciembre y el simplificador las borraba; `jungle_tree_lod.glb` tampoco las traía.
- `client/js/world/treeCrown.js` (`farTree`) simplifica solo la madera y deja una de cada dos o tres tarjetas, agrandadas. Triángulos por árbol lejano: selva 1.174 (antes 1.178, y 1.384 en teléfono); niebla en teléfono 958 (antes 1.064).
- En el Pueblo atómico los árboles grandes habían perdido el 74 % de las hojas por lo mismo: usan la misma función.
- `jungle_tree_lod.glb` ya no se carga; sigue en el repositorio.
- **Medido** en una Intel UHD 620, 1280 × 720, con sombras y sin posprocesado, alternando las dos versiones. Tiempo de GPU por fotograma (mediana, ms). El móvil es `?movil=1` en este equipo, no un teléfono. Hay los mismos triángulos o menos; lo que cuesta es pintar las hojas que antes faltaban:

  | Cámara | Alta | Baja | Móvil |
  |---|---|---|---|
  | Valle | 44,4 → 44,8 | 20,4 → 20,6 | 9,0 → 9,1 |
  | Bosque de cerca | 25,2 → 25,3 | 12,7 → 13,2 | 5,9 → 6,1 |
  | Aérea | 26,5 → 27,5 | 13,8 → 14,3 | 6,5 → 6,9 |

- La prueba está en `test/copasLejanas.test.js`.

## Helecho nuevo del Cocora (24 de diciembre de 2026)

- Los 230 helechos eran 9 conos lisos que, por el orden de los giros, apuntaban todos al mismo lado. Ahora tienen hojas curvas con hojitas (`client/js/world/fern.js`), en los mismos sitios. Siguen sin chocar ni esconder; no cambia nada en el servidor.
- **Versión lejana** desde unos 45 m (`createFernGeo({ simple: true })`): las mismas hojas con una de cada tres hojitas. Triángulos por planta: 980 de cerca y 292 de lejos; los conos tenían 72. La primera versión lejana, de hojas macizas, no parecía un helecho con la mira.
- Cinco tonos según el sitio (`tintFerns`) y material propio por ambas caras (`windMatLeaf` en `materials.js`).
- **Medido** en una Intel UHD 620, 1280 × 720, alternando conos y helecho nuevo en la misma página, sin el posprocesado. Tiempo de GPU por fotograma (mediana, ms). El móvil es `?movil=1` en este equipo, no un teléfono:

  | Cámara | Alta | Baja | Móvil |
  |---|---|---|---|
  | Junto a un grupo de helechos | 27,9 → 27,9 | 15,5 → 15,8 | 7,4 → 7,6 |
  | Valle, con sombras | 44,4 → 44,8 | 20,2 → 20,6 | 9,1 → 9,1 |
  | Aérea | 44,7 → 45,1 | 22,0 → 22,1 | 10,3 → 10,4 |

- La prueba está en `test/helecho.test.js`.

## Árboles lejanos del Malecón más livianos (24 de diciembre de 2026)

- La versión lejana de los árboles y arbustos (`lo` en `loadTreeVariant`, `maleconLoader.js`) se pinta por una sola cara. La de adentro de la copa se asomaba como triángulos oscuros. La sombra sigue con las dos.
- **Medido** en una Intel UHD 620, 1280 × 720, calidad alta, contra un control que no cambia nada (±1,1 %): el fotograma baja 7–11 % en cinco vistas, dos desde lo alto y tres a la altura de los ojos. En baja con `?movil=1` en este equipo, 2–4 %.
- Desde el suelo, el borde de algunas copas muy lejanas queda algo más dentado contra el cielo.

## Revisión: otros modelos que pintan caras que no se ven (24 de diciembre de 2026)

Solo se midió; de esta lista se aplicaron las copas del Malecón (sección de arriba). Tiempo de GPU en la Intel UHD 620 contra un control que no cambia nada (ruido de ±1,5 %; hasta ±3 % en el Cocora):

| Qué | Ahorro | Dónde está |
|---|---|---|
| Copas lejanas de los árboles del Malecón | 5–10 % en alta, 2–4 % en baja con `?movil=1` | `side` del material `lo` en `maleconLoader.js` |
| Barco del Carguero por dentro: muros, pisos y cubierta | 5–8 % bajo cubierta; afuera, nada medible | `shipModel.js` (`side: src.side`) |
| Casas del Cocora | de 0 a 7 %, dentro del ruido en casi todas las vistas | `destructibleHouses.js` |

- No sirven a una cara: las lámparas del barco (`barco_luces`, desaparecen), `barco_liso` y el casco (se ven por dentro), el pasto, las hojas y las flores.
- En las casas no se probó con muros rotos, que es para lo que llevan las dos caras.
- En el pueblo atómico y en los pisos, el agua y el skatepark del Malecón no hay ahorro.

## Contenedores del Carguero más livianos (24 de diciembre de 2026)

- **Los cerrados se pintan por una sola cara** (`tools/bake_contenedores.mjs`); antes se pintaba también la de adentro, que no se ve. Los abiertos siguen con las dos. Las colisiones y las texturas son las mismas.
- Los cerrados llevan dos tapas nuevas: abajo (se ve cuando uno cae) y detrás de la ranura de las puertas, por donde antes se colaba la luz.
- La sombra sigue calculándose con las dos caras (`shadowSide` en `containers.js`): con una queda una línea de luz al pie.
- **Medido** en una Intel UHD 620, 1280 × 720, alternando los dos modelos. Tiempo de GPU por fotograma (mediana, ms). El móvil es el modo `?movil=1` en este mismo equipo, no un teléfono:

  | Cámara | Alta | Baja | Móvil (baja) |
  |---|---|---|---|
  | Contenedor abierto | 33,4 → 31,5 (−6 %) | 8,8 → 8,4 (−4 %) | 12,0 → 11,2 (−6 %) |
  | Cerca | 33,0 → 30,2 (−9 %) | 8,7 → 8,1 (−6 %) | 13,1 → 12,8 (−2 %) |
  | Pasillo | 33,3 → 30,6 (−8 %) | 9,2 → 9,0 (−2 %) | 12,4 → 11,5 (−7 %) |
  | Aérea | 31,9 → 31,3 (−2 %) | 7,3 → 7,1 (−3 %) | 10,9 → 10,4 (−4 %) |

- La prueba está en `test/contenedoresHd.test.js`.

## Prueba: contenedores del Carguero en HD (24 de diciembre de 2026)

Prueba para saber cuánto detalle más aguanta el juego, pensando en un paquete HD para la app de escritorio. **Solo se ve con `?contenedores=hd` en la dirección**; sin eso no cambia nada, y en el móvil no se activa. Las colisiones no se tocan.

- **Modelos:** `tools/bake_contenedores_hd.mjs` escribe `carguero_hd.glb` (3,2 MB; el de siempre pesa 0,3). Cerrado, de 474 a 2.944 triángulos: onda real de 20 cm, esquineros con huecos, bisagras, barras, manijas y techo ondulado.
- **Texturas:** las del original miden lo mismo que las del juego (costado de 512 × 256). Van ampliadas al doble y el relieve, el grano y el descascarado los genera la herramienta. En memoria de video, unos 225 MB contra 50 MB (calculado).
- **Dibujo:** `client/js/world/containersHd.js` pone el detallado hasta 28 m y el liviano más allá. `?contenedores=hd:40` cambia la distancia; `hd:999` los detalla todos.
- **Material (`toContainerHdMaterial` en `cocoraAssets.js`):** Lambert con relieve. Los cerrados se pintan por una sola cara; los abiertos por las dos, porque se ven por dentro. La primera versión (PBR a dos caras) casi duplicaba el fotograma: más de la mitad era la segunda cara y casi todo el resto la iluminación física. El relieve sale casi gratis.
- **Medido** en una Intel UHD 620, 1280 × 720, con `tools/perf/contenedores_fps.mjs`. Tiempo de GPU por fotograma (mediana, ms) y cuánto más que los actuales; la última columna es el sobrecosto que tenía la primera versión:

  | Cámara | Calidad | Actuales | HD de cerca | Más | HD todos | Más, primera versión |
  |---|---|---|---|---|---|---|
  | Cerca | alta | 38,7 | 45,5 | 18 % | 58,3 | 94 % |
  | Pasillo | alta | 30,0 | 35,6 | 19 % | 42,3 | 83 % |
  | Aérea | alta | 28,4 | 27,6 | −3 % | 40,6 | 35 % |
  | Cerca | baja | 8,6 | 12,3 | 43 % | 16,5 | 68 % |
  | Pasillo | baja | 7,4 | 9,7 | 32 % | 14,8 | 72 % |
  | Aérea | baja | 6,1 | 6,4 | 5 % | 13,5 | 22 % |

- Esta tabla se midió antes de aligerar los contenedores de siempre (sección de arriba): contra los de ahora, el HD cuesta algo más de lo que dice «Más».
- La herramienta cambia de modelo cada 6 fotogramas: midiendo por tandas, la misma escena daba de 12 a 33 FPS según el momento.
- Falta medir en una gráfica dedicada, que es a la que apunta el HD.
- Prueba nueva: `test/contenedoresHd.test.js`.

## `main` traído a la rama local (23 de diciembre de 2026)

- La rama avanzó a `main` (`7fb9b04`, con la Carrera de armas de `dev-sebasjf`). El trabajo sin commit de los chats se conservó: 14 archivos tenían cambios de los dos lados y se unieron línea a línea.
- **Drones (`server/room/drones.js`, `dronesAllowed`):** la rama los permite en todos los modos y `main` los quitaba en Resurgimiento y en la Carrera de armas. Quedan en todos los modos menos en la Carrera de armas.
- Lint y tipos pasan. De las pruebas, 2105 de 2106; `botsMalecon` falló con el equipo cargado y pasa sola.

## Paracaídas: ya no se aterriza dentro de la pared de una casa (23 de diciembre de 2026)

- **Error:** al bajar dirigido contra una casa destructible, a veces el jugador quedaba dentro de un muro y no podía salir. Pasaba sobre todo junto al corredor de `finca_destructible`: 22 de 1374 caídas simuladas dirigidas hacia las casas.
- **Causa:** el choque horizontal (`resolveSlidingHorizontal`) deja pasar como escalón lo que queda hasta 0,38 m por encima de los pies, y las cajas pisables (aleros, pisos de balcón) hasta 0,85 m. En tierra el jugador se sube a ellas. En el aire no hay subida: la baranda del corredor o el alero quedaban dentro del cuerpo al bajar. Cuando por fin contaban como pared, el choque sacaba al jugador por la cara más cercana, que podía dar hacia la casa: hasta 2 m en un solo paso, dentro del muro.
- **Arreglo:** el aterrizaje en paracaídas y en caída libre se apoya también en lo que el choque deja pasar como escalón y toca la huella de los pies (`queryLandingStepY` en `playerController.js`). La regla está ahora en una sola función, `slideStepsOver` (`collision.js`), que usan el choque y el aterrizaje.
- **Resultado simulado:** 0 atascos en 1370 caídas dirigidas con paracaídas, 1282 en caída libre y 12 321 verticales sobre las nueve casas. Antes eran 22, 18 y 0 sin salida; en las verticales, 893 terminaban con el cuerpo 15 cm dentro de los escalones del techo, aunque se salía caminando.
- Prueba nueva: `test/paracaidasCasas.test.js`. Falla sin el arreglo.

## Modelos sin uso borrados (23 de diciembre de 2026)

Se borraron 35 `.glb` de `client/assets/models` que el juego no cargaba (unos 52 MB). Antes se revisó que ningún módulo JS quedara sin importar, y no hay ninguno.

- **13 edificios que ningún mapa colocaba:** `tienda`, `church`, `finca_1f`, `lab_shack`, `outpost`, `warehouse`, `rural_house`, `lumber_house`, `colonial_villa`, `stone_cottage`, `hacienda_courtyard`, `terracotta_cottages` y `ruined_house`. Salieron de `ERA_STRUCTURE_MODELS` y del proxy de colisión (`npm run build:collision`, que solo quitó esas 13 entradas). Como `preloadCocoraModels()` descarga todo el catálogo, cada partida baja ahora unos 6,5 MB menos. Ya no salen en la vitrina de Práctica. `ERA_COLLISION_CARVES` quedó vacío: solo lo usaba `ruined_house`.
- **Sin ninguna referencia en el código:** `bollo_yuca.glb` (39 MB; el Bollo usa `character_bollo.glb`), las casas coloniales de 1, 2 y 3 pisos, `finca_2f`, `finca_3f`, `cocora_monument`, `stone_bridge`, los seis muebles de `furniture/`, los caminos `equestrian_trail` y `mossy_path`, `fern`, `rock_cliff`, `ch47_transport` y los tres árboles de `maps/malecon/trees/`.
- `test/elementosInteriores.test.js` solo revisa los 7 modelos que quedan.
- El pasillo de estructuras del campo de pruebas (`flatMap.js`) pone uno de cada modelo: ahora tiene 8. Antes, `test/testField.test.js` pedía al menos 15. Ahora revisa que estén todos los modelos del catálogo que no son casas ni decorado de eventos.
- Si se vuelven a correr, `tools/import_unity_assets.mjs`, `tools/import_elementos_3d.mjs` y `tools/import_malecon_trees.mjs` crean otra vez algunos de estos archivos.
- No se tocaron `dist/` (2,3 GB de instaladores) ni `capturas/`: no están en git y siguen ahí.

## Unión con `main`: balística nueva y armas nuevas (23 de diciembre de 2026)

`main` trajo balas en vuelo, perforación, tiempo de desenfundar y multiplicadores a la cabeza más altos. Así se unió con lo de la rama:

- **`shared/config.js`:**
  - **Fusil FAL:** se queda la cadencia de la rama (150 ms) y se toma el multiplicador de cabeza de `main` (2,1).
  - **Francotirador:** se quedan la cadencia y el daño de la rama (900 ms y 68, por debajo del AWP), con la cabeza de `main` (2,35). Son 160 de daño crítico.
  - **Retroceso:** los nuevos `proneMult` de `main`, y también 0,38 para el AWP, que tiene bípode.
  - **Balística de las 7 armas nuevas:** pasa a la escala nueva y con los campos que ahora se piden (`armorPen`, `penPower` y `drawMs`). Cada arma va junto a su par: las escopetas con la de corredera, las pistolas con la Makarov, el fusil de ráfagas con el AK, el de infantería con el FAL y el AWP con el francotirador.
  - Sus multiplicadores a la cabeza siguen en la escala anterior: queda por revisar si se suben como hizo `main` con las demás.
- **`shared/spread.js`:** la dispersión extra de cadera de `main`, más el fusil de ráfagas, el de infantería y el AWP.
- **Disparo (`server/room/combat.js`, `validation.js` y `weapons.js`):**
  - el disparo lleva los dos datos, el alterno (`alt`, el triángulo) y el apuntado (`ads`, que cierra los perdigones);
  - la cadencia usa la de ráfaga y la alterna (`shotCadenceOk`) y respeta el tiempo de desenfundar;
  - el triángulo va antes que el patrón circular de perdigones de `main`.
- **`audio.js`:** el sonido de referencia de las armas nuevas (`shotSoundOf`) con el retraso del sonido por la distancia de `main`.
- **Pruebas:** fallan las 3 de `mapFingerprint`, la de triángulos del Pibe (`rigRegistry`) y `botsMalecon`. Las 5 fallan igual en una copia limpia de `main`.

## Aviso de recarga según el cargador (23 de diciembre de 2026)

- **Antes:** el aviso «RECARGA» y el contador en rojo salían con el 10 % del cargador o con las últimas 2 balas. Por eso la recortada, que lleva 2 cartuchos, lo mostraba siempre, incluso llena.
- **Ahora** depende solo del cargador:
  - **Rojo, con el aviso:** cuando queda el 30 % o menos, redondeado hacia abajo. Un cargador de 30 avisa desde 9 balas y la pistola de 7 desde 2. La recortada y el lanzacohetes solo avisan al quedar vacíos.
  - **Ámbar, sin aviso:** desde la mitad.
- **Archivos:** `LOW_AMMO` y `ammoLevel` en `client/js/player/gameFeel.js`, y la prueba en `test/gameFeel.test.js`.

## Modo Carrera de armas (23 de diciembre de 2026)

Modo nuevo en «Elige el modo». Es todos contra todos, en los escenarios de Resurgimiento (Pueblo atómico y Carguero), y se reaparece a los 5 s.

- **Reglas:**
  - Al empezar se baraja una lista con todas las armas menos el Javelin, que es guiado, y la M2 .50, que solo dispara montada en su trípode. Son 16 armas, y el último nivel, el 17, es el machete, que hace de cuchillo.
  - Todos empiezan con la primera arma y el machete. Cada baja cambia el arma por la siguiente al momento, aunque se esté vivo.
  - Gana la primera baja con el machete en el último nivel.
  - Si se acaba el tiempo, gana quien vaya más adelante: primero cuenta el nivel, después las bajas y después menos muertes.
  - No hay botín en el suelo ni cajas de caídos, y no se puede soltar el arma.
  - Una baja con el machete en otro nivel sube un nivel, como cualquier otra.
  - Morir solo, por ejemplo por una caída o por el propio cohete, no cambia el nivel.
- **Opciones del anfitrión:** escenario, jugadores (de 4 a 12, rellenando con bots), tiempo límite (5, 10 o 15 min) y dificultad de los bots.
- **HUD:** no muestra cuántas armas hay ni en cuál va nadie, a pedido. Arriba no queda nada: el tiempo se ve debajo del minimapa; al empezar sale «CARRERA DE ARMAS · Todos contra todos», y al subir de nivel el arma cambia en la mano sin ningún aviso. La pantalla final muestra quién ganó, si fue con el machete o por tiempo, y los tres primeros con sus bajas.
- **Cómo está hecho:**
  - Usa `teamMatch` con `kind: 'gungame'` y la misma forma que Resurgimiento.
  - Reutiliza su reaparición (`respawnParticipant`, `RESURGENCE_RESPAWN`), `resetForTeamRound` y el daño.
  - Nadie tiene bando (`team: null`), así que `isAlly` siempre es falso. Los bots cazan al rival más cercano (`botTeamGoal`).
  - Las reglas puras están en `shared/gunGameMode.js` y la partida en `server/room/gunGame.js`.
  - Mensajes nuevos: `SET_GUN_GAME_CONFIG`, `GUN_GAME_STATE` y `GUN_GAME_LEVEL`. Este último lleva el inventario nuevo de quien sube.
  - En el cliente:
    - el panel de la sala es `teamLobby.js` en modo `'gungame'`, sin columnas de bandos;
    - el HUD está en `teamHud.js`;
    - los textos, en `client/js/ui/gunGameText.js`;
    - `applyServerLoadout` de `main.js` lo comparten la reaparición y la subida de nivel.
- **Comprobado:**
  - Pruebas en `test/gunGame.test.js` (11).
  - En el navegador, una partida de 6 desde el menú, con estos pasos:
    - subida de nivel con el arma cambiada en la mano;
    - muerte y reaparición con el arma del nivel;
    - bots subiendo de nivel entre ellos;
    - machete en el último nivel;
    - pantalla final «¡GANASTE LA CARRERA!».
  - Sin errores en la consola.

## Rendimiento, modelos y piezas que se mueven al disparar (23 de diciembre de 2026)

- **FPS: de 55 a 60 con muchos soldados a la vista.** Medido con Chrome visible en el campo de pruebas, con 28 soldados y calidad baja:

  | Tercera persona | FPS | CPU por fotograma | Dibujo |
  |---|---|---|---|
  | Commit `7118006` (sin contorno) | 60 | 10,2 ms | 5,3 ms |
  | Con contorno, antes del arreglo | 55-58 | 15,9 ms | 11,3 ms |
  | Con contorno apagado | 60 | 11,6 ms | 6,2 ms |
  | Con contorno, después del arreglo | 60 | 10,5 ms | 5,3 ms |

  - **Causa:** el contorno de los soldados (`avatarOutline.js`) tenía un material por soldado. Con unos 60 contornos a la vista, Three.js cambiaba de material y de uniformes en cada uno: unos 5 ms de CPU por fotograma, sin depender de la calidad gráfica. Por eso bajar los gráficos no ayudaba.
  - **Arreglo:** un solo material por relación (rival o aliado). El número de stencil de cada soldado se pone al dibujarlo (`onBeforeRender`); Three.js aplica `stencilRef` del material en cada dibujo.
  - En una partida del Cocora con 6 bots no había diferencia (60 FPS, 8-9 ms): la caída solo se veía con muchos soldados en pantalla.
- **Pistola de ráfagas sin ópticas** (`shared/sights.js`, `opticMount.js`, `ironSights.js`): la mira que flotaba sobre ella era la réflex del campo de pruebas. Ahora no acepta ninguna, como la otra pistola y la recortada.
- **Recortada con dos cañones a la vista** (`tools/sawed_off_barrels.mjs`, nueva): rehace la parte de arriba de los cañones con dos tubos, bocas huecas y una costilla hundida entre ellos. Desde arriba se ve la hendidura. Conserva las piezas `barrels` y `forend`, así que la apertura de la recarga sigue igual.
- **Francotirador .50 con forma de rifle de cerrojo ártico** (Meshy, borrador B): culata verde con agujero para el pulgar, bípode plegado y telescópica larga. Mide 1,2 m, antes 1,45 m.
  - Importado con `--split "magazine=:0.10,-0.27,-1,0.275,-0.03,1" --split "bolt=:0.295,0.0,-1,0.37,0.12,-0.035"`.
  - Medidas nuevas en `COCORA_MODELS.heavy_sniper`, `IRON_LINES`, `MAG_POINTS`, `SUPPORT_AT` y `PACK_ARMS_VIEW`.
  - Créditos de Meshy restantes: 650.
- **Armas que se veían de plástico** (`tools/weapon_metal_from_color.mjs`, nueva):
  - **Causa:** los modelos de Meshy traen el mapa de metal casi en cero (el fusil de ráfagas, 97 % no metálico) y una rugosidad de 0,33 a 0,49. Con el entorno de la primera persona, toda el arma reflejaba como polímero barnizado. La AK y la M4 traen un 80 % de metal.
  - **Arreglo:** la herramienta rehace la textura de metal y rugosidad a partir del color. Lo oscuro y gris pasa a acero satinado; lo que tiene color (polímero, madera) queda mate.
  - Aplicada a las dos pistolas, los dos fusiles nuevos, la escopeta de tambor y la .50. La recortada se dejó igual, a pedido: ya traía un 59 % de metal.
  - En tercera persona y en el suelo las armas siguen con el material toon, sin cambios.
- **Corredera y cerrojos que se mueven al disparar** (`client/js/player/actionParts.js`, nuevo):
  - Piezas separadas al importar: `slide` en la pistola rápida (`-1,0.64,-1,1,1,1`), `bolt` en la de ráfagas (`-0.118,0.653,-1,0.146,0.79,-0.05`) y `charging_handle` en el fusil de ráfagas (`-0.248,0.191,-1,0.028,0.246,-0.025`). Se mantuvieron los cortes de cargador de antes.
  - La pieza va atrás en 25 ms y vuelve en 45 ms. Con el cargador vacío se queda atrás hasta recargar.
  - En primera persona arranca en `viewmodel.triggerFire`, el mismo punto que el retroceso. En tercera persona arranca en `triggerFireEffect`, solo de cerca, como el retroceso.
  - El cerrojo de la .50 no salta con el disparo: retrocede con la mano en el ciclo de cerrojo (`HAND_CYCLED`).
  - `tpWeaponMerge` no funde esas piezas (`MOVING_PARTS`).
  - El fusil de infantería no se tocó: su manija no es una pieza que se distinga en el modelo.
- **Índice derecho en el gatillo en primera persona** (`PACK_ARMS_VIEW.grip` en `fpArms.js`):
  - Antes el índice quedaba de 2 a 5 cm por debajo del gatillo en casi todas, y en la escopeta de tambor la mano iba detrás de la empuñadura.
  - Se midió en el navegador dónde cae la falange del índice (`R_point3`) en el espacio del arma y se corrió cada puño para dejarla a 1 cm detrás del gatillo medido en la vista lateral de cada modelo.
  - El fusil de infantería no tiene empuñadura de pistola: la mano toma la garganta de la culata y la muñeca se inclina 0,6 rad (`rightTurn`) para bajar el índice al gatillo.
  - En la pistola rápida la izquierda subió con la derecha (`support`) para seguir envolviéndola.
- **Mira de hierro sin ver el arma por dentro** (`applyAds` en `viewmodel.js`):
  - **Causa:** al apuntar, el plano cercano de la cámara del arma avanzaba hasta 3,5 cm antes del alza (tope 20 cm) para esconder la culata. Cortaba lo que hubiera entre el ojo y la mira: la empuñadura de las pistolas y la recortada, el cajón del fusil de infantería bajo el alza. Como las mallas son de una cara, en el corte se veía el arma hueca.
  - **Arreglo:** el plano no pasa de la parte de atrás del arma (`a.rearZ`, 1 cm antes). Las pistolas y la recortada, que quedan enteras delante del ojo, ya no se cortan. En los fusiles la culata pasa bajo el ojo y el plano queda en el mínimo (1 cm): la culata y el cajón se ven enteros, por debajo de la línea de mira.
  - Comprobado con capturas a 120, 250, 450 y 1400 ms de empezar a apuntar en las siete armas nuevas y la M4.
  - Pendiente: en la escopeta de tambor el ojo va por encima del asa y el poste delantero no se ve; el alza del fusil de infantería es un bloque macizo que tapa la mitad de abajo con la mira de hierro.
- **Fusil de infantería: el alza se oculta al montar una óptica.** Era un bloque sobre el riel que tapaba el punto rojo, la réflex y la holográfica. Se separó al importar como pieza `rear_sight` (`--split "magazine=:0.060,-0.220,-1,0.251,-0.038,1" --split "rear_sight=:0.27,0.158,-1,0.41,0.22,1"`, luego `tools/weapon_metal_from_color.mjs`) y va en `hideWithOptic` de `IRON_LINES` (`ironSights.js`), como en la AK, la M4 y la M249. Con la mira de hierro sigue a la vista.
- **Pruebas:** `actionParts` (nueva) y `contornoSoldados` (ahora comprueba que el material es compartido).
- **Comprobado en el navegador** (campo de pruebas):
  - En primera persona, la corredera de la pistola rápida retrocede 7,8 cm y vuelve en unos 30 ms.
  - La pistola de ráfagas hace tres ciclos por ráfaga.
  - La manija del fusil retrocede unos 6 cm.
  - El cerrojo de la .50 retrocede 7,5 cm con la mano.
  - La recortada sigue abriendo a 0,6 rad.
  - No hubo errores de consola.
- **Pendiente:**
  - La sujeción de la mano izquierda no se revisó.
  - En tercera persona el índice sigue cerrado sobre la empuñadura. Con el índice abierto, el dedo salía de lado (+X del arma) y no hacia el gatillo, por cómo se orienta la mano del soldado en el puño; se descartó.
  - La silueta de la .50 en el HUD es la de antes.

## Arsenal: sin morteros, dos principales y armas nuevas (23 de diciembre de 2026)

- **Morteros quitados:** el Mortero 60 mm y el Tatuco ya no existen.
  - Salieron de `WEAPONS`, `HEAVY_WEAPON_IDS`, los grupos, las variantes, el botín y las tablas del cliente (sonido, retroceso, cargado, funda, HUD, práctica y consola).
  - También se quitaron sus proyectiles (`EXPLOSIVES.mortar` y `tatuco`), su espoleta (`ARMING_CONFIG`) y su tabla de elevación (`LOB_ELEVATION`, ahora vacía).
  - Se quitaron la rama de tiro emplazado de `weapons.js` (`updateDeployAim`, `processDeployedFire`, `executeDeployedShot`) y `sanitizeDeployTarget` del servidor.
  - Se borraron `client/js/player/deployAim.js`, `test/mortarDeploy.test.js` y los modelos `weapons/mortar_60mm.glb` y `tatuco.glb`.
  - La M2 sigue emplazándose igual (`deploy: 'tripod'`).
- **Dos armas principales:** las ranuras son 1 machete, 2 secundaria, 3 y 4 principales y 5 bombas.
  - El servidor guarda `p.primaries`: dos ids en orden de recogida, que mantiene `syncPrimaries` en `shared/weaponGroups.js`. Viajan solo al dueño (`PLAYER_PRIVATE_FIELDS` en `snapshotCodec.js`).
  - Una principal que se suelta deja su hueco, y la siguiente que se recoge entra en él.
  - Con las dos llenas, recoger otra a mano cambia la de la mano. Si en la mano va otra cosa, cambia la de la tecla 3 (`weaponHeldInGroup`).
  - En el HUD, `#slot-two-hand-b` es la tecla 4. El HUD, el táctil y la ayuda de teclas usan `primaryInSlot`.
  - Con todo el arsenal (práctica, «Arsenal completo») no hay ranuras fijas: la 3 pasa a la siguiente principal y la 4 a la anterior.
  - La recogida automática del móvil toma una principal mientras quede una ranura libre.
  - El `slot` de la granada pasa de 4 a 5.
- **AK-47:** 24 de daño cada 150 ms (antes 22 cada 135). **AWM:** 68 de daño cada 900 ms (antes 76 cada 1150); sigue tumbando de un tiro a la cabeza.
- **Armas nuevas:** tienen sus estadísticas, balística, retroceso, dispersión, recarga y miras, y ya tienen modelo (ver la sección siguiente). Están en `FIREARM_SLOTS`; `WEAPONS_AWAITING_MODEL` queda vacía.

  | Arma (id) | Ranura | Cómo funciona |
  |---|---|---|
  | Escopeta recortada (`sawed_off`) | Secundaria | 2 cartuchos de 10 perdigones × 10 y mucha dispersión |
  | Pistola de ráfagas (`burst_pistol`) | Secundaria | 3 balas de 17 de daño cada 60 ms y 300 ms entre ráfagas |
  | Pistola rápida (`rapid_pistol`) | Secundaria | 13 de daño cada 240 ms, algo más lenta que la Makarov (210); el clic derecho no apunta, dispara 3 balas en triángulo cada 520 ms |
  | Fusil de ráfagas (`burst_rifle`) | Principal | 4 balas de 17 de daño cada 65 ms y 360 ms entre ráfagas |
  | Fusil de infantería (`battle_rifle`) | Principal | Semiautomático, 40 de daño cada 290 ms |
  | Escopeta automática de tambor (`drum_shotgun`) | Principal | 8 perdigones × 8 cada 250 ms y 12 en el tambor |
  | Francotirador antimaterial .50 (`heavy_sniper`) | Principal | 115 de daño, 1,9 s entre tiros y 3 balas |

  - Las mecánicas están en `shared/fireModes.js`:
    - **Ráfagas:** en el cliente, `stepBurstTrigger`. En el servidor, `shotCadenceOk` y `noteShot`, que reemplazan la comprobación de `lastShotAt` en `executeAuthoritativeShot`.
    - **Triángulo:** `triangleDirs` y `shotRounds`. El cliente manda `alt: true` (`server/validation.js`) y el servidor reparte las tres balas y gasta tres del cargador.
- **Quedó sin usar:** el dibujo del arma emplazada (`deployProps.js`, `deployHands.js` y sus llamadas en `soldierAvatar.js`), el efecto de salida en `explosivesFx.launchBlast` y los perfiles de sonido `mortar`/`tatuco`. No hacen nada sin un arma `deploy: 'mortar'`; quedan para limpiar.
- Pruebas: `armasNuevas` (nueva) y `ranurasArmas` y `autoPickup` (cambiadas). Se ajustaron las que nombraban los morteros.

## Modelos de las armas nuevas (Meshy) y su activación (23 de diciembre de 2026)

- **Modelos:** las siete se hicieron con la API de Meshy (text-to-3d: borrador y refinado con textura PBR).
  - Se importaron con `tools/import_cc0_weapon.mjs --tex 1024 --pbr 512,256 --max-tris 9000` a `client/assets/models/weapons/<id>.glb`. Cada una tiene 9000 triángulos y pesa entre 180 y 340 KB.
  - La primera persona usa su PBR. La tercera persona y el suelo usan el color en toon.
  - Para repetir un modelo, los ids de las tareas de Meshy están en el registro de la sesión; no en el repo. La clave va en `.env` (`MESHY_API_KEY`, ignorado por git).
- **Catálogo y variantes:**
  - `COCORA_MODELS` en `cocoraAssets.js`: `yaw` π/2, porque la boca viene en −X, y `grip`, `hand` y `bore` medidos sobre una vista lateral con rejilla.
  - Una variante por arma en `shared/weaponVariants.js`, que con eso entra en el catálogo de botín.
  - Línea de mira y riel en `IRON_LINES` (`ironSights.js`).
- **Primera persona:** brazos del pack con nuestra arma (`PACK_ARMS_VIEW` en `fpArms.js`, como la M249 y el RPG), con agarre y apoyo medidos. Postura de pistola para las tres secundarias.
  - Recargas en `reloadMotion.js`:
    - La recortada es abatible de verdad (`sampleBreakOpen`): los cañones con el guardamanos (piezas `barrels` y `forend` del GLB) giran 0,6 rad sobre la bisagra (`BREAK_HINGE`), la parte de atrás sube, salen las vainas con la boca arriba, la izquierda trae dos cartuchos de la cartuchera a las recámaras y cierra subiendo el guardamanos. `reloadMotion` devuelve `breakOpen` (0..1) y `breakActionParts`/`updateBreakAction` (`magazinePart.js`) lo aplican en primera y tercera persona. El cartucho en la mano es el de la escopeta.
    - Las demás usan los puntos de su cargador y su manija (`MAG_POINTS`). El bullpup lleva el cargador detrás de la empuñadura, y la .50 tiene cerrojo a la derecha y lo acciona tras cada tiro (`FP_CYCLE`).
  - El resto de tablas por arma también tienen sus entradas: ADS, adelanto, retroceso, distancia del ojo y apoyo (`weaponAnchors.js`), sacudida, retroceso del cuerpo, escala de óptica y apoyo medido en tercera persona.
- **Cargadores de verdad:** las seis armas con cargador lo traen como pieza aparte, el nodo `magazine`.
  - Se separó al importar con `--split "magazine=:x0,y0,z0,x1,y1,z1"`, una caja en el espacio del GLB de Meshy (el nodo de origen no tiene nombre).

    | Arma | Caja |
    |---|---|
    | `burst_pistol` (subfusil compacto) | `0.349,-0.952,-1,0.730,-0.171,1` |
    | `rapid_pistol` (cargador largo) | `0.136,-0.95,-1,0.952,-0.269,1` |
    | `burst_rifle` | `0.241,-0.462,-1,0.622,-0.056,1` |
    | `battle_rifle` | `0.060,-0.220,-1,0.251,-0.038,1` |
    | `drum_shotgun` | `-0.161,-0.315,-1,0.100,0.006,1` |
    | `heavy_sniper` | `0.196,-0.165,-1,0.374,-0.027,1` |

  - Al recargar, el nuevo `client/js/player/magazinePart.js` mueve la pieza en primera persona (`viewmodel.js`) y en tercera (`soldierAvatar.js`):
    - el cargador sale con la mano izquierda, desplazado lo que la mano se aleja del brocal (`reloadMotion` ahora devuelve `well`);
    - el viejo cae por gravedad;
    - el nuevo sube con la mano y entra.
  - Usa las mismas fases que el cargador de utilería, que con ellas ya no se muestra.
  - Las piezas se guardan en un `WeakMap`, no en `userData`, porque `clone` lo copia con JSON.
  - En el navegador se midió la pieza durante la recarga en vacío del fusil de ráfagas: en su sitio hasta el 25 %, baja ~28 cm con la mano, cae y vuelve encajada al 57 %. La .50 hace lo mismo.
  - La recortada no tiene cargador: se separaron sus cañones con `--split "barrels=:-0.166,0.104,-1,0.111,0.357,1" --split "forend=:-1,-0.016,-1,-0.166,0.357,1"`.
  - En tercera persona `mergeHeldWeapon` (`tpWeaponMerge.js`) fundía esas piezas con el resto del arma al compartir material, y no se movían: ahora deja sueltas `magazine`, `barrels` y `forend`, pero solo en las armas de `MOVING_PART_WEAPONS` (`magazinePart.js`). El AK, la M4, el MP5 y la Makarov también traen un nodo `magazine` y siguen fundidos, sin mallas de más en cada soldado. `soldierAvatar.js` solo mueve piezas en esas armas.
- **Ajustes de diciembre (pedido del 23):**
  - Las pistolas cambiaron de modelo: la de ráfagas usa el subfusil compacto con empuñadura delantera y la rápida la de cargador largo. Se intercambiaron los GLB y todas sus medidas (catálogo, `IRON_LINES`, `PACK_ARMS_VIEW`, `MAG_POINTS`, apoyo, ojo, adelanto y silueta del HUD).
  - Las armas a una mano se ven más grandes: pistolas ×1,3 y recortada ×1,2, con todas sus medidas escaladas (`size`, `hand`, `bore`, miras, agarres y puntos de recarga).
  - Mira de hierro de las principales: el ojo va justo sobre lo más alto del lomo (perfil medido en el navegador). Antes el asa del fusil de ráfagas, el alza del de infantería y el cajón de la de tambor tapaban el centro. El fusil de ráfagas tiene el ojo a 0,2 m (antes 0,15).
  - Armas a una mano más cerca en primera persona: en cadera `hip` [-0.02, 0.03, 0.12] (la rápida, 0.05 de alto) en `PACK_ARMS_VIEW`, y al apuntar el ojo a 0,38 m de la mira (`EYE_RELIEF`, antes 0,45–0,5). Las manos no tapan el alza.
  - Cadera en primera persona: el fusil de ráfagas y el de infantería se ven más cerca y más rectos (`hip` y `hipRot` en `PACK_ARMS_VIEW`); antes quedaban pequeños y cruzados hacia el centro. En tercera persona se comparó de lado con el AK y la sostienen igual.
- **Francotirador .50:** se apunta por la máscara de su telescópica de fábrica, con los zooms del Cóndor (8x/16x) y el rótulo «ÓPTICA .50». No se le monta otra óptica.
  - `SCOPED_SNIPERS` en el nuevo `client/js/player/weaponTraits.js` se usa en `weapons.js`, `viewmodel.js`, botín, HUD y táctil.
- **Sonido y efectos:**
  - Disparo y recarga prestados de su arma de referencia (`SHOT_SOUND_OF` y `RELOAD_SOUND_OF` en `weaponTraits.js`, aplicados en `audio.js`). La recortada recarga con las piezas del revólver.
  - Cada arma tiene su vaina, humo, fogonazo y familia de foley. La recortada no expulsa vainas al disparar.
  - Si el GLB no carga, se ve el arma clásica v1 de su clase (`CLASSIC_FALLBACK`).
- **Activación:**
  - Las siete están en `FIREARM_SLOTS` y tienen su `LOOT_TYPES`.
  - El botín suelto reparte el mismo 54 % de armas de fuego entre las 14 (`FIREARM_LOOT_WEIGHTS` en `server/room/loot.js`). Las nuevas le quitan parte a las de su clase.
  - También aparecen en las copias del catálogo, el paquete aéreo (`shared/crate.js`), «solo esta arma» de Equipos, el arsenal de práctica y la silueta del HUD.
- **Pruebas:**
  - Cambiadas: `armasNuevas` (ahora exige que se recojan y salgan en el mapa), `weaponRegistry`, `viewmodelPose`, `armasV1`, `ironSights` y `tpWeaponMerge` (el cargador queda suelto).
  - Suite completa (23 de diciembre, tras los ajustes): 1991 de 1994 pasan; solo fallan las tres de `mapFingerprint`, que ya fallaban.
  - En el navegador (campo de pruebas): las siete se ven en cadera, apuntan y recargan en primera persona, sin errores de consola.
- **Pendiente:**
  - La pistola rápida quedó con poco daño por segundo (13 cada 240 ms): revisar en partidas si hay que subirle el daño.
  - La recortada en tercera persona solo se comprobó midiendo el giro de la bisagra, no a la vista de cerca.
## Modo Zombie: pantalla de carga, manadas, jefes y más dificultad (28 de diciembre de 2026)

- **Pantalla de carga propia.** `LOADING_THEMES.zombies` en `client/js/ui/mapLoading.js` (fotos en `client/assets/ui/carga/zombis/`, rótulo, consejos y estilo `mls-zombies` en rojo); `buildMatchMap(seed, mapId, theme)` lo recibe de `main.js`. Las seis fotos (zombis y personajes peleando en el pueblo, con sangre, humo y grano) las hace `node tools/capture_cargas_zombis.mjs` (escenas en `tools/cargas_zombis_vistas.mjs`, acabado en `tools/carga_zombis_scene.js`).
- **Manadas en sitios al azar.** Ya no salen de a uno por los bordes: `aparecer_manada` (`rust/cocora-sala/src/zombis.rs`) busca un sitio libre al azar en las franjas abiertas, entre `spawnMinDist` y `spawnMaxDist` de alguna persona y con camino hasta ella, y pone ahí de 4 a 7 juntos (`pack`; crece con la ronda hasta 14). Solo si no encuentra sitio usa los bordes de antes.
- **Más dificultad.** 12 zombis en la ronda 1 (`8 + 4r + 0,3r²`: 36 en la 5 y 78 en la 10), hasta 36 a la vez, vida 180 + 130 por ronda, corren desde la ronda 2, el golpe quita 45 cada 650 ms y la vida tarda más en volver. Rodeada, a una persona no le pegan todos a la vez (`hitGraceMs`): sin eso, la manada mataba en un tick.
- **Jefe por ronda.** Cuando cae el último zombi sale un jefe (`ZOMBIE_BOSSES`: El Mohán, La Patasola, El Sombrerón, La Madremonte, El Silbón y El Descabezado, por turnos; cada vuelta y cada ronda con más vida, rapidez y golpe) y la ronda no acaba hasta matarlo. Es más grande (`scale`; el rayo de las balas se escala igual en `combate.rs`), corre más que una persona, salta cercas, **tumba la casa que toca** (`tumbar_casas`: apaga sus cajas `scenario_house` y avisa la huella; el cliente la aplasta en escombros en `zombieWorld.razeHouse` y la devuelve al acabar) y tiene lo suyo: pisotón, embestida, llamar una manada o curarse. La cabeza y el Tiro Mortal no lo matan de un tiro (le duelen más), no pierde extremidades y la Dinamita le quita una parte. Al caer da 1000 puntos a cada persona en pie y deja munición. Aviso `zombie_boss` (`S2C.ZOMBIE_BOSS`) con `action`; barra de vida en `zombieHud.js`.
- **Andar de zombi.** Usaban los clips de los jugadores con el machete y quedaban en guardia, como con un arma. `client/js/player/zombiePose.js` pone, después de animar, el tronco echado adelante, la cabeza ladeada y los brazos estirados al frente, y el zarpazo al golpear; las piernas siguen con el clip. No se aplica al que se arrastra ni al muerto.
- Pruebas: 18 de sala (`pruebas/zombis.rs`: manadas, jefe, casa tumbada, respiro entre golpes) y `test/zombieMode.test.js` con las cifras nuevas. Visto en el juego: la pantalla de carga y la manada llegando; la pose, en las capturas de la herramienta. **No se probó jugando** una ronda entera con el jefe ni ver caer una casa: solo las pruebas de sala.
- **Nombres de personajes.** Solo cambia el `label` en `shared/loadout.js` (los `id` siguen igual): `cunado` → Pablo Escobar, `ejecutiva` → Makima, `juan` → Trump, `andres` → Milei, `eduard` → Putin.
- **Zombis sin vida ni contorno, y espectador solo de jugadores.** `isZombieId` (`shared/zombieMode.js`) reconoce el id `zombie_…`. En `network.js` su relación es `'zombie'`: sin placa de nombre y vida y sin contorno rojo. Al herirlos sigue saliendo el número de daño, pero no la barra de vida del rival (`showEnemyHealthFeedback` en `main.js`). `getSpectateTargets` los salta: al morir solo se sigue a jugadores, y si no queda ninguno, cámara libre. Visto en el juego: la manada sin contorno ni placas y la lista de espectador vacía con 12 zombis vivos; no se probó con dos personas.
- **Granadas compradas.** Ya no se dan dos al empezar (`startGrenades: 0`): se compran en `layout.grenadeStation` (400 puntos, de a `grenadePack` y hasta `grenadeMax`), con `zombie_buy` de clase `grenade` (`limpieza.rs` y `comprar_en_zombis`).
- Pendiente: en el Carguero (`ZOMBIE_MAP_IDS`) el jefe no tiene casas que tumbar; los escombros son la misma malla aplastada, sin polvo ni sonido propio.

## Modo Zombie: núcleo (23 de diciembre de 2026)

Modo nuevo en el menú: supervivencia cooperativa por rondas, solo humanos, en el Pueblo atómico y de noche. No cambia los demás modos.

**Servidor en Rust desde el 28 de diciembre de 2026.** Al unir `main` entró la migración a Rust, que borró el servidor de Node, y el de este modo era de Node (`server/room/zombies.js`, en el commit `26bb48ad`): el botón del menú seguía ahí pero la partida no arrancaba. Se portó a `rust/cocora-sala`:

- `rust/cocora-sala/src/zombis.rs`: rondas, aparición, IA del zombi, puntos, compras, ventajas, mejora, potenciadores, extremidades, reaparición y final. `rust/cocora-rules/src/zombis.rs`: las fórmulas de `shared/zombieMode.js`. Los ajustes se hornean con `node tools/rust/hornearZombis.mjs` (`zombis_datos.rs`; el CI lo comprueba con `--comprobar`).
- Es un tipo de partida más (`Tipo::Zombis` en `equipos.rs`), sin bandos. Un zombi es un participante con `zombi`. Ganchos: `danar` y `eliminar` (`combate.rs`), `revisar_ganador` (`royale.rs`), `empezar` y `terminar_sin_personas` (`vestibulo.rs`), `avanzar_participante` y `zombie_buy` (`sala.rs`), `hay_drones` (sin el bono del Halcón por baja) y `zombies` en `game_started` y en la partida en curso (`instantanea.rs`).
- Los zombis usan la navegación de los bots (multitud, ruta por esquinas o esquiva); para eso varias funciones de `bots.rs` pasaron a `pub(crate)`. El muro de una barrera se agrega al mapa ya armado: `MundoRayos::agregar` (`cocora-rayos`).
- Mensaje `zombie_buy` en `limpieza.rs` (8 por segundo, solo de pie) y `zombies` en las opciones de `start_game`; `tests/data/limpieza.jsonl` se corrigió a mano (cabecera, `zombies: false` en los casos de `start_game` y seis casos nuevos).
- El resumen por tick (`resumen.rs`) solo trae lo del modo cuando se juega: las 85 partidas congeladas no cambian y no se subió `VERSION`.
- Pruebas: 16 de sala en `rust/cocora-sala/src/pruebas/zombis.rs` (las de `test/zombieMode.test.js` de aquel commit) y 4 de reglas en `cocora-rules`.
- Diferencias con el de Node: el azar del modo es `Mulberry32` con la semilla del mapa + 31 (antes `Math.random`), y la hora del día de la sala vuelve al terminar la partida, no solo al volver a la sala.

Lo que abajo dice «Servidor» describe el código de Node; los nombres de Rust están en los `///` de `zombis.rs`.

- **Ajustes y reglas** (`shared/zombieMode.js`, `ZOMBIE_CONFIG`): todo lo que se puede tocar (vida, cantidades, tiempos, puntos y los costos de la fase siguiente) y las fórmulas puras.
  - Zombis por ronda: `4 + 2r + 0,15r²`, y la mitad más por cada jugador extra (6 en la ronda 1, 39 en la 10).
  - Vida: 150, +100 por ronda hasta la 9 y ×1,1 por ronda después.
  - Paso: trotan (4,2 m/s) en las rondas 1–2 y corren (6,4 m/s) desde la 3; en la primera ronda de cada paso un tercio va al anterior. Antes caminaban hasta la ronda 2 y corrían desde la 5.
- **Servidor** (`server/room/zombies.js`, estado en `room.zombieMatch`):
  - Rondas con cola de aparición, tope de 24 vivos y 5 s de pausa entre rondas.
  - Los zombis son participantes con `isZombie` (cuerpos propios, ver «Cuerpos de zombi»): reciben balas, cabeza y explosiones como cualquiera. Van al jugador más cercano por la malla de los bots y golpean (50 de daño cada 0,8 s).
  - Puntos: +10 por impacto, 60 por baja, 100 a la cabeza y 130 con el machete. `spendZombiePoints` queda listo para las compras.
  - Se empieza con pistola (15 + 32 balas), machete, 2 granadas y 500 puntos. La vida vuelve sola tras 5 s sin golpes.
  - Quien cae vuelve al empezar la ronda siguiente; sin nadie en pie termina la partida (ronda, bajas y puntos).
- **Cliente:** tarjeta «Zombie» en el menú, marcador (`client/js/ui/zombieHud.js`: ronda en números romanos, puntos con las ganancias flotando, zombis que faltan y aviso de ronda) y pantalla final propia.
- Prueba nueva: `test/zombieMode.test.js`. Probado en el juego: empieza, se ve de noche, los zombis llegan y golpean, y termina. Disparar y ver subir los puntos en pantalla solo está cubierto por la prueba.
- **Barreras y armas de pared** (sitios y precios en `ZOMBIE_LAYOUT`, `shared/zombieMode.js`):
  - Cuatro muros norte-sur parten el pueblo en franjas. Se empieza en la del centro; de pie junto a un muro, **E** lo compra (750, 1000 y 1250 puntos) y se quita entero. Los zombis solo nacen en las franjas abiertas.
  - Seis puestos de armas: revólver (500) y subfusil (1000) en el centro; escopeta, carabina, AK-47 y ametralladora (hasta 3000) en las otras franjas. Si ya se tiene el arma, se compra su munición a mitad de precio. El arma nueva reemplaza a la del mismo grupo.
  - El servidor cobra y decide (`handleZombieBuy`); el muro es la misma caja de choque en servidor y cliente (`addZombieBarriers`). Dibujo y aviso de compra en `client/js/world/zombieWorld.js`.
  - Probado en el juego: se ven los muros con su precio y los tableros, sale el aviso y se compra el revólver con E. Abrir una barrera jugando solo está cubierto por la prueba. Las balas atraviesan los muros.
- **Caja de armas y ventajas** (`ZOMBIE_PERKS` y `ZOMBIE_LAYOUT` en `shared/zombieMode.js`):
  - Caja de armas (franja del centro, 950 puntos): da al azar un arma que no se tenga, entre ocho (incluye francotirador y lanzacohetes), y la deja en la mano.
  - Tres ventajas, una vez cada una, que se pierden al caer: **Segundo Aire** (te levanta una vez con la vida llena; 500 jugando solo, 1500 con más gente), **Caldo de Costilla** (vida 250; 2500) y **Aguardiente Bravo** (+50 % de daño a los zombis con balas y machete; 2000).
  - El servidor aplica todo (`handleZombieBuy`, `zombieDamageScale`, `emitZombiePerks`); el cliente dibuja los puestos, muestra el aviso y las ventajas que se tienen junto a los puntos.
  - Probado en el juego: se ven los avisos de la caja y de las tres ventajas con su precio. Comprarlas y sus efectos solo están cubiertos por las pruebas.
- **Máquina de mejora y potenciadores** (`ZOMBIE_POWERUPS` y `ZOMBIE_CONFIG` en `shared/zombieMode.js`):
  - Máquina de mejora (Lejano Este, 5000 puntos): el arma que se lleva en la mano hace el doble de daño a los zombis y queda con el cargador lleno y munición. Una vez por arma; la mejora se pierde al caer o al cambiar el arma por otra de su grupo.
  - Potenciadores: un zombi deja uno al morir con 4 % de probabilidad (máximo 4 por ronda), dura 30 s en el suelo, se recoge al pasar y vale para todos. **Munición Llena**, **Tiro Mortal** (30 s: una bala o un machetazo mata), **Puntos Dobles** (30 s) y **Dinamita** (mueren todos los zombis vivos y 400 puntos a cada jugador).
  - Servidor: `maybeDropZombiePowerup`, `takeZombiePowerup` y la compra `upgrade` en `handleZombieBuy`. Cliente: rombos de color que giran (`zombieWorld.js`), cartel al recogerlo y contador de los que duran junto a los puntos.
  - Probado en el juego: el aviso de la máquina y, con mensajes simulados, los rombos, el cartel y el contador. Recogerlos y sus efectos solo están cubiertos por las pruebas.
- **Cuerpos de zombi** (`ZOMBIE_BODY_VARIANTS` en `client/js/player/characterModels.js`; ids en `characters` de `ZOMBIE_CONFIG`):
  - Siete cuerpos hechos con Meshy como los demás personajes (`meshy_output/personaje-zombi1…7`): hombre, mujer, viejo, vieja, gordo, flaco y deforme. Cada zombi sale con uno al azar.
  - Van en una lista aparte de `CHARACTER_VARIANTS`: no salen en el selector de la sala, no se precargan y no entran en las pruebas de los 20 cuerpos. Se cargan al aparecer el primero.
  - **No pasarles `tools/fix_skin_weights.mjs`:** al zombi 1 le dejó la malla en picos. Se usan tal como salen de `build_meshy_character.mjs`.
  - Probado en el juego: en una partida se vieron bien el hombre, el gordo y el flaco, caminando. Mujer, viejo, vieja y deforme no se han visto de cerca.
  - Al morir y mirar por los ojos de un zombi, los brazos usan la ropa del soldado base (`setArmsOutfit` fallaba por no tener ropa propia).
  - La caja de armas ya no falla a ratos en su prueba: un arma sustituida por otra de su grupo puede volver a salir.
- **Extremidades** (`limbs` de `ZOMBIE_CONFIG`, `ZOMBIE_LIMBS` y `zombieLimbHit` en `shared/zombieMode.js`):
  - El daño en un brazo o una pierna se acumula en esa extremidad; al pasar del 30 % de la vida máxima del zombi (mínimo 30), la pierde. El lado sale del punto del impacto respecto a su cuerpo (`hitZombieLimb`, llamado desde `zombieDamageScale`); si esa ya no está, cuenta para la otra.
  - Con una pierna va al 60 % de su paso; sin las dos se arrastra a 0,9 m/s (`isProne` y `MOVE_MODE.PRONE_CRAWL`, la animación de cuerpo a tierra). Con un brazo pega el 70 % y sin brazos el 40 %.
  - **En la cabeza muere** de un tiro o un machetazo (`headshotKills`). Cambia el equilibrio de las rondas altas; se apaga ahí mismo.
  - Mensaje nuevo `ZOMBIE_LIMB` (`{ id, limbs }`) y `limbs` en el estado del modo. El cliente encoge el hueso del codo o de la rodilla en cada fotograma, justo después de animar (`updateZombieAvatars` en `main.js`): los clips devuelven la escala, así que hacerlo cada cierto tiempo no sirve.
  - Probado en el juego solo con un mensaje simulado: se ve al zombi sin antebrazos. Perder piernas y arrastrarse solo están cubiertos por la prueba; no hay sangre ni trozo que caiga.
- **Golpe y machete:** el cliente escucha `ZOMBIE_ATTACK` y el zombi lanza el tajo del machete como zarpazo (`triggerFireEffect`); el machete no se dibuja (`updateZombieAvatars` oculta `weapons.fists`). Visto en el juego. No hay animación de mordida propia.
- **Dificultad por jugadores:** `zombieCrowdScale(jugadores)` (`perPlayer` de `ZOMBIE_CONFIG`). Solo, todo queda como estaba; cada jugador real de más suma 75 % de zombis por ronda, 25 % de vida, 10 % de golpe, 5 % de velocidad (tope 1,25), una ronda de adelanto en el paso, 8 zombis vivos a la vez (tope 64) y 40 % más ritmo de aparición. Se calcula al empezar cada ronda con los jugadores que siguen en la partida. El modo no lleva bots (se quitan al empezar).
- **Sonidos:** 36 muestras `zombie_*` en `client/assets/sounds/zombies/` (14 gruñidos, 7 de ataque, 4 de mordisco, 6 de dolor, 5 de muerte), hechas con `node tools/build_zombie_sounds.mjs` a partir del paquete CC0 de criaturas que ya usaban el oso y el jaguar, bajadas de tono. Las reproduce `audio.playZombieVoice` desde `main.js`: gruñido cada 3–9 s por zombi, ataque o mordisco al golpear, queja al recibir daño y grito al morir. Se cargan al empezar la partida (`DEFERRED_SAMPLE`). Oídos en el juego gruñido, ataque y mordisco; dolor y muerte no (el navegador de prueba no puede disparar).
- **Falta (fases siguientes):** animación de mordida, sangre y trozos al perder una extremidad, perros zombi (necesitan esqueleto de cuatro patas), barricadas, rondas especiales, auto-reanimación, animación del golpe y sonidos propios, y un mapa cerrado hecho para el modo.

## Personajes sin huecos en la piel (23 de diciembre de 2026)

Resumen: ningún personaje deja ver ya el fondo a través del cuerpo al animar (todos en 0,05 % o menos, medido de pie, corriendo, trepando y cuerpo a tierra).
- **Costuras cerradas:** cuñado y ejecutiva.
- **Material de dos caras** (`OPEN_SEAMS`): drifter, Petro, Uribe, bollo y guerrillero.
- **Ya eran de dos caras:** pibe, paisa, novia y maga. Por sus rajas se ve la tela de dentro, no el fondo.

- **Ejecutiva:** 31 costuras de axila cerradas con `close_skin_seams.mjs`. Pasó de 0,50 % a 0,03 % y su estiramiento mejoró (`skinStretch`: de 8,6 cm y 18 láminas a 7,8 cm y 29). En `REPAIR_OPTIONS` ya no se corta.
- **Uribe y bollo:** al cerrar, Uribe pasaba de 41 a 128 láminas y el bollo a 12,6 cm (su hueco es la entrepierna bajo la falda). Van de dos caras: de 0,73 % y 0,40 % a 0 %.
- **Guerrillero:** su hueco no venía de las costuras (cerrarlas apenas cambiaba: 1,39 % → 1,30 %). Eran los faldones sueltos de la camisa vistos por debajo. Va de dos caras: de 1,39 % a 0 %.

- Al correr, trepar o ir cuerpo a tierra se veía el fondo por la espalda bajo la axila izquierda, por los costados y por la entrepierna. La causa eran 32 costuras: vértices repetidos en el mismo punto, una copia con pesos del brazo (o de un muslo) y otra del tronco (o del otro muslo). Eran los cortes de `cutWebs`, que evitan que la piel se estire en láminas, pero al mover el brazo las copias se separaban.
- Herramienta nueva `tools/close_skin_seams.mjs` (con `tools/lib/skinSeams.mjs`). Hace dos pasos:
  1. Da a cada grupo de copias el mismo peso, la media de las copias.
  2. Vuelve a difundir los pesos con `fix_skin_weights` sin cortar.
  Así la axila se pliega en lugar de abrirse. Solo toca brazo-tronco y muslo-muslo.
- `character_cunado.glb` rehecho con ella. Medido con el render de caras vistas por dentro en cuatro posturas (de pie, corriendo, trepar y cuerpo a tierra, 8 ángulos): pasó de 1,46 % a 0,07 %, igual que los cuerpos limpios.
- En `REPAIR_OPTIONS` (`fix_skin_weights.mjs`) el cuñado ya no se corta, para que una reparación posterior no vuelva a abrir las costuras.
- Precio: la axila se estira algo más con los brazos arriba. `skinStretch` mide 11,4 cm (dentro del límite de 12) y 103 láminas. Al cuñado se le subió el límite de láminas a 110; en las capturas no se ve estirado.
- Prueba nueva: `test/skinSeams.test.js`. Cuenta las costuras abiertas de cada cuerpo y no deja que suban (`PENDING`). Al cerrar las de otro personaje, se pone su valor a 0.
- **Pibe, paisa y drifter:** cerrar sus costuras estira mucho la piel (su brazo va pegado al costado en un tramo largo). Pibe pasa de 15 a 21 cm y de 40 a 272 láminas; paisa, de 20 a 42 cm; drifter, de 21 a 26 cm. No se cerraron.
- **Drifter y Petro, de dos caras:** eran los dos con material de una cara por los que se veía el fondo (drifter 1,61 %, Petro 0,41 % aun con su forro). Con dos caras quedan en 0 % en las cuatro posturas: por la raja se ve la tela de dentro. Las láminas no cambian. Están en `OPEN_SEAMS` de `tools/ajustes_skins_p2.mjs`, que se los pone y ya no los vuelve a una cara. Petro conserva su forro.
- **Probado y descartado:** un forro general a los dos lados de cada costura, que generalizaba el de Petro. Bajaba el fondo visto de drifter de 1,61 % a 0,72 % con 2400 triángulos más; con dos caras el resultado es 0 % y no añade ninguno.
- **Cómo se midió:** el personaje en las posturas del juego, desde 8 ángulos y dos alturas, dibujado dos veces: con el lado de material que usa el juego y con dos caras. Cuenta como hueco lo que en el segundo dibujo es cuerpo y en el primero es fondo. Correción de la primera revisión: pibe y paisa salieron con huecos porque ese conteo los dibujó de una cara.

## Pantallas de carga con fotos nuevas (23 de diciembre de 2026)

- **Portada (antes del lobby):** los 4 mapas en columnas unidas con degradado y cinco personajes delante (Abelardo, Petro, La garra, Uribe y el cuñado). Tres formas, para que no se recorten los extremos: `splash.jpg` (16:9), `splash_43.jpg` (menos de 3:2) y `splash_movil.jpg` (menos de 4:5).
- **Carga de cada mapa:** 10 fotos por mapa en `client/assets/ui/carga/<mapa>/`, en orden al azar y fundiéndose cada 4,5 s (`client/js/ui/mapLoading.js`). Los sectores del Malecón usan las del mapa entero. Se piden aparte y una a la vez: no alargan la carga.
- **Sin pantalla negra al empezar:** la portada lleva incrustada en `index.html` una miniatura de 1 KB (`tools/lib/portadaMini.mjs`, la rehace `capture_cargas.mjs`) y se precarga; de cada mapa se baja una foto al abrir el juego. El mapa no empieza a armarse hasta que esa foto está en pantalla (`mapLoading.show` devuelve una promesa), así no se ve antes la portada.
- **Peso:** 4 MB las 40 fotos (WebP 1600×900, menos de 240 KB cada una) y entre 200 y 270 KB cada portada.
- **Cómo se hacen:** `node tools/capture_cargas.mjs` (encuadres en `tools/cargas_vistas.mjs`). `tools/capture_splash.mjs` no servía tres librerías nuevas y el juego no arrancaba con él; corregido. `tools/splash_scene.js` queda para el fondo del lobby; su `captureSplash` pisaría la portada nueva.
- Prueba nueva: `test/fotosCarga.test.js`.

## Salto en tres fases (23 de diciembre de 2026)

Antes el salto en tercera persona era un solo tramo del clip de Meshy a ritmo fijo, para saltar y para caer. No seguía el arco de la física: una caída larga se quedaba congelada en el último fotograma, bajar un bordillo arrancaba el despegue y al aterrizar corriendo el cuerpo pasaba de golpe a la carrera. Ahora (`client/js/player/jumpPhases.js`):

- **Despegue:** las primeras 0,2 s del clip al pulsar (`JUMP_TAKEOFF_S`). Caer de un borde va directo al aire, y un `FALL` de menos de 0,12 s (escalones) sigue con la marcha (`FALL_GRACE_S`).
- **Aire:** nodo nuevo `air` en `soldierAnimGraph.js`. Mezcla tres poses del mismo clip (subiendo, arriba con las piernas recogidas, cayendo con las piernas estiradas) según la velocidad vertical: la del jugador local (`airControl.vy`) o la de la instantánea en los remotos. Las poses se midieron sobre el clip (`JUMP_AIR_POSES`).
- **Aterrizaje según la velocidad de caída** (`landingImpact`):
  - En un salto normal o corriendo, la cadera baja unos centímetros y vuelve. Los pies quedan donde estaban (IK de piernas) y el tronco se adelanta un poco (`applyLandingDip` en `soldierAvatar.js`). Solo cerca de la cámara, como los pies en el terreno.
  - El clip de amortiguar sale solo tras una caída fuerte (más de 9,5 m/s, unos 2 m), casi quieto (menos de 3 m/s). Dura más cuanto más fuerte fue la caída. Antes salía en cada salto de más de 0,6 s y también caminando rápido.
- Fundidos propios del salto (`JUMP_FADE_S`): despegue y aterrizaje 0,08 s, aire 0,14 s.
- Sin el paquete de Meshy, el aire sigue siendo el clip de saltar de siempre.
- Prueba nueva: `test/saltoFases.test.js`. Revisado con capturas del banco de personajes (despegue, subida, arriba, caída larga y los tres aterrizajes).

## Juego en primera persona (22 de diciembre de 2026)

- La partida empieza en primera persona y la V (o el comando `camara`) cambia a tercera a pie. `cameraMode` en `client/js/player/controller.js` se calcula: es `'third'` fija en el avión, en caída libre, con paracaídas, en vehículos, sentado en una atracción (`ridingAttraction.seated`) y con un gesto (`emoteId`), lo dice `isForcedThirdView()`. Ahí la V no cambia la vista a pie. En los demás casos devuelve la elegida (`_chosenView`, `'first'` por defecto y al empezar cada partida).
- En el avión la V alterna cabina y vista exterior. Ya no existe `cabin_first` en ese ciclo.
- Siguen igual la mira en tercera del mortero y la M2 por su alza.

## Machete y mezcla de disparos (22 de diciembre de 2026)

- **Machete:** ya no dibuja trazadora al golpear (`onShotFired` en `main.js`); era la línea en el centro de la pantalla. Los brazos de las armas blancas van más cerca de la cámara (`PACK_VIEW`, `fpPackRig.js`): `fists` con `hip` `[0.17, -0.12, 0.18]` y `hipRot` `[0, -0.5, 0]` (la mano a ~0.42 m, antes ~0.60 m, y la hoja casi de canto a la derecha para no tapar el centro). Durante el tajo vuelve a una postura centrada (`PACK_VIEW.fists.attack`, `meleeAttacking()` en `fpPackRig.js`, mezcla `meleeStrikeBlend` en `viewmodel.js`), así el golpe cruza la mira y `fists_combate` con z +0.1. Para que el machete se vea entero en la guardia y en los dos tajos, `FP_MELEE.cafetero.tilt` baja de 0.55 a 0.32 (`fpMelee.js`): la hoja pasa por encima de la mira y la punta no se sale. Revisado con `tools/fp_shots.mjs`.
- **Pistola con silenciador:** agarre táctico, ladeada 0.3 rad a la izquierda y las manos 3 cm más arriba en cadera (`SUPPRESSED_CANT` y `SUPPRESSED_LIFT` en `viewmodel.js`, con `suppressorOn` que guarda `setSuppressor`). Se endereza al apuntar y entra y sale con suavizado.
- **Silenciador (pistola y subfusil):** timbre nuevo y +5 dB. En `tools/sound/weaponSources.mjs`: tomas «Isolated» de 9 mm subidas de tono (1.18–1.28), corte más alto (5.2/4.8 kHz) y estante más suave (−5 dB), mecanismo más fuerte, y `PERSPECTIVE_OFFSET_DB.sup`/`supFar` de −11/−11.5 a −6/−6.5. Se regeneraron solo los `*_sup*` con `node tools/build_weapon_sounds.mjs --only pistol,smg` (los demás archivos y el manifiesto no cambian). Se oyen hasta 90 m (`SUPPRESSED_MAX_HEAR`, antes 70).
- **Sin vainas:** el disparo propio ya no suena con la vaina cayendo (`_sfxOwnShot`, `sfxEngine.js`). El bombeo y el cerrojo siguen. `casingSample` queda en `sfxRegistry.js` sin usarse.
- **Disparos frente a pisadas:** `SHOT_BUS_GAIN` sube de +9 a +10 dB (`shotMix.js`) y las pisadas bajan de 0.38/0.36 a 0.21/0.2 (`SFX_MIX.stepWalk`/`stepSprint`).

## Guía de personajes 3D (21 de diciembre de 2026)

- `docs/PERSONAJES_3D.md`: cómo se hace un personaje jugable, de la imagen de Meshy al registro en el juego.
- `tools/simplify_character.mjs`: reduce el modelo de Meshy a ~25k triángulos (antes era un script suelto fuera de git).

## Consola y campo de pruebas (rama `dev-sebasjf`, 21 de diciembre de 2026)

- **Una sola consola** (`client/js/ui/devConsole.js` + `consoleCommands.js`), con `F2` (reasignable) o `º`. Funciona en la sala y en la partida, con ayuda, historial y autocompletado. En Práctica se mantienen los comandos de la consola anterior: `carro tesla`, `moto gixxer subir`, `heli`, `ir levadizo`, `ir <x> <z>`. Las palabras de vehículos y lugares están en `ui/devVehicleWords.js`, y `devConsole.js` las sigue exportando para `devConsole.test.js`.
- **Campo de pruebas:** el anfitrión, a solas, escribe `campo`. Se entra a un mapa plano (semilla reservada `FLAT_TEST_MAP_SEED`, generada con `mapId` `cocora`, con `kind: 'flat'`). Es una torre con un piso por zona: tiro, obstáculos, arena, barrio, estructuras, vitrinas y hangar de vehículos. Se sube por un ascensor con panel y cada piso tiene su consola.
  - Mapa: `shared/map/flatMap.js`
  - Servidor: `server/room/testField.js`
  - Cliente: `client/js/world/testField.js`, `hangarPaint.js`, `showcase.js`, `testEnvironment.js`
  - Pantallas: `client/js/ui/testFieldPanel.js`, `vehiclePreview.js`
  - Wiki: `docs/Cocora-Wiki/04 Jugabilidad/Campo de pruebas.md`
- **Hangar:** las 12 plazas salen de `vehicleBaySpot(i)` (dos filas de 6), que comparten el servidor, la pintura y las pruebas. Si se agrega un vehículo, cabe en una tercera fila (revisar `test/testField.test.js`).
- **Cambios en el menú y los controles:**
  - Se quitaron los botones de Práctica del menú Esc.
  - En el campo no se usa la B.
  - La rueda del ratón ya no cambia de arma con un menú abierto (`core/input.js`).
- **Al fusionar `main`:**
  - El `placeOnGround(p, x, z, yaw)` del campo pasó a llamarse `testFieldPlace`, porque `lobby.js` tiene su propio `placeOnGround(p, spot)`.
  - La tormenta del campo solo corre con `tormenta on`.

## Campo de visión más contenido en tercera persona (22 de diciembre de 2026)

- El ajuste «Campo de visión» se aplica entero a la primera persona (60° a 110°). A la tercera solo le llega el 40 % (`THIRD_FOV_SHARE` en `core/settings.js`, función `thirdPersonFov`): de 70° va de unos 63° a 83°, antes de 52° a 102°. Con el campo alto la cámara del hombro se veía muy lejos.
- Lo usan la cámara (`camera.js`), la sensibilidad al apuntar (`input.js`) y la nota de Ajustes, que dice los grados de cada vista. Prueba `campoVision`.

## Teclas nuevas y modo de apuntar en tercera persona (22 de diciembre de 2026)

- **Marcar (ping) pasa a la T.** Antes iba en la rueda del ratón y en la L, que quedó libre. Pulsar dos veces seguidas sigue marcando enemigo.
- **Cambiar mira pasa a Alt izquierdo.** Antes iba en la T.
- **Se quitó la acción de cubrirse.**
  - Se borraron la tecla (`cover` en `KEY_ACTIONS`), el envío de `PLAYER_INPUT_BUTTONS.COVER` en `input.js` y el aviso «[ALT] CUBRIRSE» del HUD (`#cover-prompt`, `hud.js`).
  - La física de la cobertura (`shared/physics/cover.js`) y el servidor siguen igual, pero ninguna tecla la pide.
- **Clic de la rueda: modo de apuntar en tercera persona** (Ajustes `tpAimMode`, también en Ajustes > General):
  - `sight` (de fábrica): «Por la mira». Al apuntar con un arma de mano se pasa a primera persona, como antes.
  - `zoom`: «Zoom de cámara». Se queda detrás del hombro, la cámara se acerca y el campo de visión se cierra como el del arma, sin los aumentos ni la máscara de la mira.
  - Solo cambia en tercera persona a pie (`camera.js` `toggleTpAimMode`). Al cambiar sale el texto «Apuntado: …» (`main.js` `onTpAimModeChange`).
  - Las armas que apuntan por la mira (`TP_ADS_FIRST_WEAPONS`) pasaron de `controller.js` a `gameFeel.js`, con `tpAimsThroughSight` y `TP_AIM_MODES`. `weapons.js` `getScopeInfo` no pone óptica en tercera persona con zoom.
- Pruebas en `terceraPersona` y `pingsYBotTactics`. En el navegador, en el campo de pruebas, con la M4A1:
  - La rueda mostró el texto y, apuntando, siguió en tercera persona (campo de visión de 70° a 46°).
  - Con la rueda otra vez, el apuntado volvió a la mira en primera persona.
  - La T puso la marca azul y el Alt cambió la mira.

## Accesorios de las armas en el campo de pruebas (22 de diciembre de 2026)

- Las consolas de Recepción y del Polígono de tiro tienen la sección **Accesorios del arma** (`ui/testFieldPanel.js` `renderAttachments`):
  - Se elige el arma. Al abrir, sale la de la mano; la lista trae todas las que se tienen y admiten mira o silenciador.
  - Botones de mira: «Sin mira» y las compatibles con esa arma. La montada se ve resaltada.
  - Silenciador «Puesto / Quitado» en la pistola y el subfusil. Es uno solo para las dos armas, como con la U.
  - Se aplica al momento, sin pasar por la consola, y sirve para un arma que no esté en la mano.
- `player/weapons.js`: `selectSightFor(arma, mira)` (`selectSight` la usa con el arma en mano) y `setSuppressorOn(on)`.
- `main.js` pasa al panel `attachments`, `setSight` y `setSuppressor`, y con `?debug` expone `__cocoro.testFieldPanel`.
- Prueba `accesoriosCampo`. En el navegador, en el Polígono de tiro:
  - Con la pistola en la mano se quitó el silenciador.
  - Con la consola se montó la mira 4x en la Carabina M4A1 sin sacarla.
  - Al sacarla, ya llevaba la 4x.

## Contorno de los soldados y marcas (ping) nuevas (22 de diciembre de 2026)

- **Contorno delgado** de los demás soldados (`client/js/player/avatarOutline.js`):
  - Es un casco invertido: una copia de cada malla con piel del cuerpo que comparte geometría y esqueleto, dibujada por dentro y engordada en el shader. Mide 1,3 px y, pasados unos 40 m, se afina con la distancia (tope de 4,5 cm).
  - Tiene prueba de profundidad: **no se ve a través de las paredes**.
  - **Solo la silueta exterior según la cámara.** El cuerpo de cada soldado escribe en el stencil su número (1 a 255) y su contorno solo se pinta donde no está ese número. Así no salen líneas por dentro, donde el brazo tapa el torso, y el contorno de uno sí se ve sobre otro soldado que está detrás. Para eso el lienzo (`quality.js`, `stencil: true`) y la textura del reescalado (`upscaler.js`, `stencilBuffer: true`) llevan búfer de stencil. Todos los contornos comparten un material por relación y el número de stencil se pone al dibujar cada uno (antes había uno por soldado y costaba unos 5 ms de CPU con muchos a la vista). En el Polígono de tiro, el stencil quita entre el 33 % y el 39 % de los píxeles del contorno (las líneas de adentro) en calidad baja y alta.
  - `network.js` lo crea la primera vez que dibuja a cada jugador remoto (`syncAvatarOutline`) y le pone el color de su relación. Fuera del modo Equipos todos son rivales. Como comparte geometría con el cuerpo, `avatarLod.js` también lo simplifica.
  - En Ajustes: `outlines` (encender o apagar), `outlineEnemyColor` (rojo `#ff3b30`) y `outlineAllyColor` (celeste `#38bdf8`), con selector de color. `settings.js` sanea los colores (`hexColor`).
  - Con WebGPU (experimental) no se dibuja, porque `onBeforeCompile` no corre.
- **Marcas** con la T (antes, la rueda del ratón o la L; `shared/pings.js`, `server/room/pings.js`, `ui/pingMarkers.js`, `main.js` `onPingRequest`):
  - Una pulsación pone una marca **azul** fija donde apunta la mira.
  - Una segunda pulsación en menos de 350 ms (`PING_DOUBLE_MS`) la vuelve **roja** (enemigo) en el mismo punto.
  - Pulsar con la mira sobre la marca propia la quita (mensaje `clear`).
  - Una por jugador (`PING_MAX_PER_PLAYER = 1`): la nueva reemplaza a la anterior. Duran 5 s (`PING_TTL_MS`).
  - Ya **no siguen al enemigo** ni llevan `targetId`. Tampoco hay marcas de objeto ni de vehículo.
  - En pantalla, un ícono pequeño con la distancia en metros y el nombre de quien la puso debajo.
  - La regla de la pulsación es la función pura `pingPressAction`.
  - El rayo de la mira choca con lo que hay encima del mundo: soldados (rivales, compañeros, bots, muñecos), vehículos y objetos del suelo (`ui/pingAim.js` `pickPingHit`, cápsula, caja girada por el rumbo y esfera; cajas de vehículos con `vehicleView.pingBoxes()`). La marca cae en el punto del choque y se queda fija ahí.
  - Toca `shared/` y `server/`: hay que reiniciar el servidor de `npm start`.
- Pruebas: `contornoSoldados` y `pingAim` (nuevas), `pingsYBotTactics` y `text`. En Práctica, la marca apuntando a un muñeco a 11 m cayó a 0,4 m de su centro, a la altura del pecho; el contorno sigue visible después de cambiar el color desde Ajustes. En el navegador se vio el contorno de un bot a 2,5 m y a 12 m, la marca azul, la roja con doble pulsación, el quitado apuntando y la desaparición a los 5 s.

## Tercera persona: cámara pegada al hombro, cambio de hombro y aviso de disparo bloqueado (22 de diciembre de 2026)

Base: `datos-temp/investigacion_game_feel_tps.md`. Constantes y funciones puras en `client/js/player/gameFeel.js` (`TP_CAMERA`, `TP_TURN`, `TP_RECOIL`, `TP_LEAN`, `BODY_FADE`). No se tocó `shared/`; `CAMERA_FEEL_CONFIG` sigue igual y ahora se usa solo fuera de a pie.

- **Cámara pegada al hombro** (`camera.js`, a pie):
  - Ya no usa el resorte de seguimiento: gira y sigue al personaje en el mismo fotograma. Medido en el navegador: 0 cm de desvío girando a 3 rad/s, 1 cm caminando (antes 19 cm) y 0,3 mm corriendo en curva.
  - Sin balanceo al caminar.
  - La sacudida ya no mueve la cámara de sitio: va en el alabeo y en parte del cabeceo, sin orbitar.
  - Se suavizan solo los saltos bruscos de altura (escalones, bordillos), con `stepJumpM`. Las cuestas se siguen pegadas.
  - Apuntar y entrar a un interior cambian la distancia y el hombro con un resorte corto; antes saltaban de golpe.
  - El vehículo, la caída y la muerte siguen con el resorte de antes.
- **Empujón del disparo:** unos 2 cm hacia atrás por la línea de la mira (`addFireShake`). No mueve la mira.
- **Cambio de hombro:**
  - Acción nueva `shoulder`, tecla **B** por defecto, configurable en Ajustes. Lo que estaba en la B se movió: **cambiar de asiento** pasa a la **O** (`KEY_ACTIONS.seat`, `vehicleDriving.vehicleKeyAction`) y **elegir arma en Práctica** a la **P** (`main.js`). Quien ya había cambiado esas teclas en Ajustes conserva las suyas.
  - Ajuste "cámara sobre el hombro izquierdo" (`shoulderLeft`).
  - Botón táctil "Hombro" (`NEED.thirdPerson`) y línea en la ayuda.
  - Al asomarse por una esquina en cobertura, la cámara pasa sola a ese hombro (`coverPeekSide`).
- **Aviso de disparo bloqueado** (`player/tpAim.js`, `weapons.probeAimBlocked`, cada 0,1 s):
  - Si la bala chocaría antes del punto bajo la cruz (una esquina pegada al personaje), la cruz se apaga y aparece una marca roja donde chocaría (`#aim-block`, `hud.js`).
  - El disparo no cambia: `shotOriginKind` es la misma regla que ya usaba `weapons.js`.
- **Cámara más clara:**
  - El rayo de la cámara atraviesa postes y señales (cajas de hasta 0,55 m en planta) y barandas por debajo del hombro, como ya hacía con los troncos.
  - Apuntando queda más cerca (1,85 m; antes 2,15 m).
  - El cuerpo propio se mantiene entero más tiempo al acercarse la cámara y se vuelve transparente entre 1,45 y 0,55 m (`BODY_FADE`).
- **Cuerpo** (`soldierAvatar.js`):
  - **Giro en el sitio:** el tronco gira hasta 63° con los pies quietos. Pasados 55°, los pies se realinean en 0,32 s (`TP_TURN`). Antes patinaban todo el tiempo desde 30°. No hay clip de paso: los pies giran, no caminan.
  - **Retroceso por arma** (`TP_RECOIL`): la muñeca sube más con la pistola y el revólver, y el hombro y la espalda van más atrás con la escopeta, el francotirador y las pesadas.
  - **Inclinación al esprintar** (`TP_LEAN`): hacia dentro de la curva y atrás al frenar. Solo se dibuja.
  - **Tronco hacia la mira:** con las piernas en diagonal ya existía (`footCounterYaw`); no cambió.
- **Pruebas nuevas:** `terceraPersona`, que mueve `updateCamera` con un jugador de prueba: giro de 90°, balanceo, hombro, sacudida, bordillo, cuesta, `muzzleBlocked` contra una caja del mapa, giro en el sitio, retroceso e inclinación. También `touchLogic` (botón del hombro).
- **Pendiente:**
  - Ver el aviso de bloqueo en el navegador contra una esquina real; en la prueba automática no apareció ninguna.
  - Un clip de paso para el giro en el sitio.

## Subfusil nuevo, un tiro por muestra y silenciador solo en pistola y subfusil (22 de diciembre de 2026)

- **Error corregido: cada disparo sonaba como una ráfaga.** Las tomas "Double Tap", "Burst", "Slow Burst" y "Spray" de Snake traen de 2 a 10 tiros, y `extractShots` (con 0,6 s entre golpes) las tomaba enteras. El subfusil sonaba con 3 a 6 tiros por disparo y los fusiles y la M60 hasta con 9. Ahora esas tomas llevan `last: true` (lo pone solo `snake()` en `weaponSources.mjs`) y de cada una se usa el último tiro, el único con la cola libre. `findOnsets` (`tools/sound/dsp.mjs`) tiene un parámetro nuevo, `maxBack`, para separar tiros dentro de una ráfaga.
- **Subfusil (MP5) con sonido propio:** 9 mm en automático ("Spray" y "Burst"), algo más agudo, con más chasquido y menos grave que la pistola, y una cola más corta. La pistola usa el tiro suelto, el doble y la ráfaga lenta, así las dos armas ya no comparten toma.
- **Silenciador solo en la pistola y el subfusil** (`SUPPRESSIBLE_WEAPONS` en `shared/suppressor.js`). El M4A1, el AK-47 y el francotirador ya no lo admiten: no aparece en su panel, no se recoge solo para ellos y sus armas del suelo ya no traen silenciador. Se borraron sus muestras `_sup` y `_sup_far`. **El servidor de `npm start` debe reiniciarse para aplicar la regla.**
- **Disparo con silenciador más real:**
  - parte de la toma "Isolated" de Snake, sin la reverberación del sitio (`supNear`);
  - el corte sube a 2,8-3 kHz y los medios-agudos bajan 9-10 dB (`supShelf`), así se oye el "pff" seco del 9 mm y no un golpe apagado;
  - la corredera y el cerrojo son grabados (`supMech`: "Slide Release" de la pistola y "Bolt Release" del AR, más agudo, para el MP5), en lugar de clics sintéticos;
  - la cola es más baja y corta (`supTailDb`, `supLen`).
  
  En el juego, el clic sintético del mecanismo ya no se refuerza x1,8 con silenciador (`weaponFoley.ownShotLayers`).
- **Pruebas ajustadas:** `silenciador`, `autoPickup` (panel del arma), `shotMix` y `weaponFoley`.
- **Peso:** 15,2 MB de descarga y 37,2 MB al arrancar.

## Disparos y recargas reales de Snake's Authentic Gun Sounds (22 de diciembre de 2026)

- **Fuente nueva y liviana.** Mientras no se puedan bajar los paquetes de armas de Sonniss 2020–2024, se usan los dos paquetes gratuitos "Snake's Authentic Gun Sounds" de F8 Studios (itch.io, uso comercial libre, sin atribución). Pesan unos 25 MB y van fuera del repo, en `~/Downloads/sonidos-snake` (`LIBRARIES.snake` en `tools/sound/weaponSources.mjs`). Licencia y tomas en `client/assets/sounds/CREDITOS.md`.
- **Disparos cercanos y propios** de pistola, subfusil, M4A1, AK-47, escopeta, francotirador, M60 y M2 .50: ahora salen de grabaciones reales del calibre más cercano (9 mm, 5.56, 7.62x39, calibre 20, .308, 7.62x54R). El revólver no cambió, porque no hay toma de revólver.
- **Lejanos sin cambio.** Snake solo grabó de cerca. La receta tiene un campo nuevo, `keep: ['far']`, y `tools/build_weapon_sounds.mjs` deja esas perspectivas tal como están: no borra sus archivos ni su entrada del manifiesto, y no pide las grabaciones de la FFSL, que ya no están en disco. El disparo lejano con silenciador (`_sup_far`) sí se rehace, a partir de las tomas de Snake.
- **Recargas, bombeo, cerrojo, gatillo vacío y revólver** con tomas reales de Snake (`tools/sound/sfxSources.mjs`, ayudante `snk`). Reemplazan los recortes viejos y los clics sintéticos.
- **Peso:** 15,5 MB de descarga y 39,1 MB al arrancar, dentro del límite de `soundBudget`.
- **Escuchas comparativas** (antes y después) generadas en la carpeta temporal del chat; no van al repo.

## Brazos más pequeños, miras a escala y sonidos de Sonniss (22 de diciembre de 2026)

- **Tamaño del arma en pantalla.** Hay un ajuste nuevo, "Tamaño del arma en pantalla", de 70 a 110 % y 85 % por defecto (`viewmodelSize` en `core/settings.js`).
  - El arma ya se dibujaba con su propia cámara: el campo de visión del mundo no la mueve. Lo comprobé con el mundo a 60°, 78° y 110°: la cámara del arma se quedó en 67°.
  - En cadera, esa cámara se abre según el ajuste y el arma baja un poco. Al apuntar vuelve al encuadre de antes, así la mira queda igual.
  - El AK (`rifle`), con su encuadre de 39,4°, se veía el doble de grande que las demás. Lleva un factor propio, `VIEWMODEL_PACK_SIZE`.
  - La lógica está en `viewmodelFov` y `viewmodelShift` de `player/gameFeel.js`, y `viewmodel.heldFov()` la aplica.
- **Miras a escala del arma.** Se agregó `OPTIC_SCALE` por arma (pistola 0,55, revólver 0,58, subfusil y escopeta 0,82, rifles y M60 0,9) y un retoque por mira para la holográfica, la 3x, la 4x y la nocturna (`opticMount.js`).
  - `scaleOpticForWeapon` escala la malla junto con `below`, `rear`, `front` y `piggyY`, así que el asiento y el apuntado se recalculan solos.
  - Se aplica en los tres lugares donde se monta una mira: `viewmodel.js`, `fpPackRig.setSight` y `loot.js`.
- **Sonidos de Sonniss GDC 2019.** Licencia sin atribución obligatoria; el detalle está en `client/assets/sounds/CREDITOS.md`.
  - Nueva biblioteca `sonniss19` en `tools/sound/weaponSources.mjs`. Los originales van fuera del repo, en `~/Downloads/sonidos-sonniss-gdc/2019`. Se bajaron del espejo público por rangos, solo los archivos usados.
  - **Pasos:** tierra y grava reales (`step_sand`). Hay pasos de carrera con roce de equipo para pasto, piedra, madera, arena y metal (`step_<suelo>_run`, `weaponFoley.stepSampleName`). Sin la toma de esa superficie, suena el paso normal.
  - **Caídas:** hay una por material (`body_fall_dirt`, `_stone`, `_wood`, `_metal`, en `weaponFoley.fallSampleName`).
  - **Daño:** la bala que entra en el cuerpo (`hit_body`) suena antes del quejido, con volumen según el daño (`playDamage(damage)`).
  - **Arma blanca:** tajo y golpe en carne nuevos (`melee_swing`, `melee_hit`).
  - **Manos y equipo:** salen de grabaciones reales de bolsos (`heal_cloth`, que también usan la recarga y la curación).
- **Carga y rendimiento.** La prueba nueva `soundBudget` limita la descarga a 21 MB y la memoria al arrancar a 80 MB; hoy son 15,2 MB y 38,4 MB, más 11,6 MB diferidos. Las caídas y los pasos de carrera poco usados se decodifican en tiempo libre (`DEFERRED_SAMPLE`).
- **Pendiente: los paquetes de armas de Sonniss 2020–2024.** Mientras tanto, los disparos cercanos salen de Snake (sección de arriba). Su descarga pide pasar el control de Cloudflare y su espejo responde 504, así que no se descargaron. Si alguien los baja a mano, basta cambiar las tomas en `WEAPON_SOUNDS` y volver a correr `tools/build_weapon_sounds.mjs`.
- **Pruebas ajustadas:**
  - `fpPackOptics`: la sonda ahora tiene en cuenta la escala de la mira.
  - `viewmodelVisible`: el NaN ahora se inyecta en los resortes del retroceso, que reescriben `recoilZ`.
  - `opticMount`, `gameFeel` y `soundBudget`: casos nuevos.

## Sonido de las armas más real y balas amarillas (22 de diciembre de 2026)

Sin muestras nuevas: son capas que se agregan en tiempo real sobre las tomas grabadas. La lógica pura está en `client/js/audio/weaponFoley.js` y se prueba en `test/weaponFoley.test.js`.

- **Balas:** los trazadores pasan del azul claro a amarillo cálido (`#ffd36b`). Si dan a un jugador, son más naranjas e intensos (`#ffb030`). Se cambia en `TRACER_RGB` y `TRACER_HIT_RGB` de `world/effects.js`.
- **Distancia:** el disparo de otro jugador suena con el retraso de la velocidad del sonido (343 m/s). Primero se ve el fogonazo y luego se oye. No aplica a menos de 8 m y el retraso máximo es 1,2 s. La cola del disparo anterior se funde cuando llega el nuevo.
- **Disparo propio:**
  - Suma un golpe grave en el pecho según el tipo de arma.
  - Suma el ciclo del mecanismo, con la ida y la vuelta del cerrojo o la corredera. La escopeta y el francotirador no lo llevan porque ya tienen su bombeo o su cerrojo grabado.
  - Con silenciador, el golpe grave baja y el mecanismo se oye más.
  - Al aire libre, el valle devuelve un eco apagado, como mucho uno cada 0,22 s. En un interior no hay eco: suena la sala larga.
- **Recarga:** se oyen las manos y la ropa entre las piezas.
  - En la recarga táctica, el cargador va al portacargador.
  - En la recarga en vacío, el cargador cae al suelo y suena según lo que se pisa (tierra, piedra, madera, metal o agua).
  - El revólver, la escopeta y las armas de cinta no sueltan cargador.
- **Arma blanca:** cada tajo tiene su propio tono y su propia fuerza. Un golpe en un cuerpo suma un golpe sordo grave.
- **Prueba:** `shotMix`. El disparo propio ahora agrega varias voces, así que la prueba busca la voz de la toma por su arma.

## Sensación en primera persona (22 de diciembre de 2026)

Plan a partir de `datos-temp/investigacion_game_feel_fps.md`, con estilo de punto medio: mucho impacto, pero sin estorbar la puntería. Las piezas puras están en `client/js/player/gameFeel.js`, `triggerBuffer.js` y `audio/ownShotLedger.js`, y se prueban en `test/gameFeel.test.js`.

- **Respuesta:**
  - El disparo propio suena en el fotograma del clic (`main.js` `onShotFx`), no con el eco del servidor, que llegaba un ping tarde. Su eco ya no lo repite (`ownShotLedger`).
  - Gatillo en vacío (`dry_fire`, que estaba sin usar).
  - Las semiautomáticas guardan un clic hecho hasta 120 ms antes de que el arma esté lista.
- **Impacto:**
  - Hitmarker con pop y fundido, y variantes: cabeza, chaleco o escudo (gris azulado), y baja o abatido (rojo y más grande).
  - Sonido de baja y de chaleco roto (sintetizados).
  - Polvo, astillas y chispas según el material, con `impactMaterial`, el mismo que decide el sonido.
  - Hit-stop de 55 ms del arma al acertar un golpe cuerpo a cuerpo.
- **Cámara:**
  - La sacudida es por trauma: suave, se suma y tiene alabeo. Se mantiene `triggerCameraShake`.
  - Sacudida al disparar según el arma (`FIRE_SHAKE`).
  - Al recibir balas, la vista se ladea al lado contrario del tirador. Es solo alabeo: no mueve la puntería.
  - Inclinación al moverse de lado.
  - Pulso en la recarga, en las fases de `MAG_RELOAD_PHASES`.
  - El enclosure también se mide en primera persona.
- **Arma en mano (`viewmodel.js`):**
  - Retroceso con resorte y rebote, con ladeo y corrimiento al azar.
  - Se ladea al moverse de lado.
  - Se queda atrás al subir, caer y aterrizar.
- **Fogonazo:** ilumina el mundo con una luz del pool fijo (`addLightAnchor` con prioridad), no con una `PointLight` propia. Con 0 luces en la calidad no hay luz.
- **HUD:**
  - El contador del cargador se pone ámbar en el 25 % y rojo parpadeante en las últimas balas.
  - Aviso «RECARGA» o «SIN MUNICIÓN» bajo la cruz.
  - Viñeta roja que late con menos del 30 % de vida, con latido sonoro.
  - El destello de daño sube en el acto y se apaga en 0,42 s.
- **Sonido:**
  - Volumen de cada disparo variable en ±1,5 dB. El tono sigue en ±1,8 %, porque el ±4 % de antes sonaba a otra arma.
  - Clic mecánico en las últimas 3 o 4 balas.
  - Sala larga del disparo propio en interiores (`ownShotSends`).
  - Ducking del ambiente con disparos y explosiones cercanas (`duckAmbience`).
  - Pitido y mezcla apagada tras una explosión muy cercana (`playEarRing` y `muffleMix`, un paso-bajo antes del limitador). Al quedar aturdido también se apaga la mezcla.
- **Ajustes:** «Sacudida de cámara» (0–100 %) e «Inclinar la cámara al moverse de lado».
- **Fuera del alcance:**
  - Ragdoll al morir.
  - Demora para disparar después de esprintar (el usuario no la quiso).
  - Buffer de recarga: la R no se bloquea por otras acciones, así que no hacía falta.
  - Desaturación con poca vida: un `backdrop-filter` de pantalla completa costaba demasiado.
- **Prueba E2E (`test/e2e/lanMultiplayer.spec.js`) al día con la sala nueva:**
  - Entra cuando aparece la ficha «TÚ» (antes esperaba `#waiting-panel`, que ya no existe).
  - Pone los bots en el panel de la sala y arranca con JUGAR en Battle Royale. Con la cantidad elegida, el servidor pone esos bots justos.
  - En el stderr ignora solo los avisos «CONGELADO» de la carga: los congelones del juego ya los mide con `MAX_FREEZES`.
- **Falta probar en el juego:** las intensidades (`FIRE_SHAKE`, `SHAKE_CONFIG`, `HIT_PUNCH`, `VIEW_RECOIL`) están calculadas pero no se han jugado.

## Vehículos militares retirados (17 de diciembre de 2026)

Se quitaron los siete vehículos militares hechos con Meshy: Humvee, Humvee con torreta, tanque, camión lanzamisiles, buggy, Little Bird armado y el Black Hawk de decorado, con sus modelos, armas de vehículo, sonidos, botones táctiles, herramientas y pruebas. Quedan el Hummer, la moto, la bicicleta, el helicóptero de transporte y los 8 civiles del Malecón. La huella del Valle del Cocora cambió porque ya no está el Black Hawk.

## El Pibe rehecho y el porro del baile (17 de diciembre de 2026)

- **El Pibe:** el rigging de Meshy había puesto la tibia y el pie derechos dentro del balón del modelo original. Ahora tiene el esqueleto simétrico de El Vago, con las articulaciones medidas en su malla, los pies apoyados y la manga cortada en línea recta. Lo armó `meshy_output/personaje-pibe/v2/` (carpeta local, fuera de git) y `tools/build_meshy_character.mjs --sin-separar`.
- **«Echarse un porro»** (`client/js/player/tpSmoke.js`): el porro va entre los dedos, se prende, la mano lo lleva a los labios en cada calada (`drags` en `shared/emotes.js`), la brasa se aviva y el humo sale de la boca con la mano apartada. La boca se mide en la malla de cada personaje.
- **Prueba de la piel:** `skinStretch.test.js`, `itemClip.test.js` y las herramientas que usan `tools/lib/avatarNode.mjs` medían siempre al soldado base, porque los cuerpos se cargan solo al elegirlos. Ahora cargan los 20.

## Resumen

| Área | Qué cambia para el jugador |
|---|---|
| Mapa nuevo | Gran Malecón del Río (Barranquilla), se elige en la sala junto al Valle del Cocora |
| Valle del Cocora renovado | Anillo panorámico andino 360° e impostors exteriores (0 árboles 3D pesados fuera de `640 × 640 m`), río azul-turquesa cristalino con rápidos, surcos de café y texturas PBR `512×512` manteniendo semilla `2026`, colisiones y 30+ FPS |
| Hora del día y clima | Día (con Sol 3D) o noche (con Luna 3D), y nubes 3D siempre visibles con cielos variables, poco nublados, parciales o nublados |
| Vehículos civiles | 4 carros y 4 motos, con interior en primera persona |
| Movimiento | Saltar barandas, rejas y carros; cubrirse; nado nuevo; animaciones de Meshy |
| Atracciones | Puente levadizo que se maneja, rueda Luna del Río y carrusel |
| Bots | Navegan en el Malecón por los puentes, sin tirarse al río |
| Rendimiento | Cerca del doble de FPS en el Malecón |
| Carga | El mapa se arma al pulsar JUGAR, con pantalla de carga |

## 1. Gran Malecón del Río

- Mapa de unos 1,4 km que une tres sectores: Central, Norte y Sur (`malecon_rio`). Los sectores sueltos también existen como mapas.
- **Zona Sur:** avenida y caños con puentes, zona industrial con bodegas a las que se entra, parque de diversiones, obra y patio de contenedores.
- **Extremo sur realista (Isla La Loma / Ventana de Campeones):** reconstrucción fiel a las fotos satelitales reales con trazados curvos orgánicos (Catmull-Rom) y bocas viales abiertas a cota unificada (`0.30 m`) sin andenes ni líneas circulares que corten las calles: rotonda de la Aleta del Tiburón con 12 pétalos radiales terracota/marfil y cebras peatonales, bifurcación curva desde el Puente Levadizo con isleta triangular de achurado amarillo, plazoleta curva en la boca del caño con 2 pérgolas gris-azuladas en V, 4 jardineras en cruz y mirador curvo, y vía sureste con bahía de parqueadero diagonal en espina de pescado (`45°`), caseta blanca, sendero bicolor y bosque denso de ribera.
- **Skatepark** con bowl hundido de verdad.
- **Río:** agua con olas, corriente, espuma y color según la profundidad. Nadar con la cabeza fuera no quita vida ni aliento. Quien se ahoga reaparece en el paseo.
- **Brazos del río (Zona Sur):** los tres llegan con agua hasta el límite del mapa y se pierden en el monte, con orillas de tierra irregulares. El río se dibuja con una sola lámina de agua; antes faltaba en cuatro zonas.
- **Orilla:** andén y muro de concreto entre la baranda y el agua, en el Central y el Norte. El andén se queda y el muro se puede saltar hacia el río: las dos cosas son a propósito (decidido el 15 de diciembre de 2026), no las cambies.
- **Calles:** asfalto sin pixelado, y empalme entre el Norte y el Sur con líneas y andenes alineados.
- **Borde del mapa:** monte, ciudad de fondo y choques donde se cortan las vías.
- **Árboles con fruta:** la uva de playa se come con E, cura 15 de vida y vuelve a crecer. Los árboles se derriban con disparos, explosiones, machete o cuchillo.
- **Huellas en la arena** del jugador, de los demás y de los bots.

Archivos: `shared/maps.js`, `shared/map/malecon*.js`, `shared/map/skatepark*.js`, `shared/fruitTrees.js`, `client/js/world/malecon*.js`, `riverWater.js`, `asphaltDetail.js`, `calle72Roundabout.js`, `fruitTrees.js`, `remoteFootprints.js`.

## 2. Atracciones

- **Puente levadizo:** se sube y se baja con E desde su caseta. Las plumas avisan 6 s, el tablero sube en 8 s y baja solo a los 30 s.
- **Luna del Río:** con E se abre la puerta y se entra caminando. Adentro se camina y con ESPACIO se sienta o se levanta. Caben dos por cabina y solo se sube o se baja abajo.
- **Carrusel Veneciano:** se sube parándose encima o con E.
- **Colisión en lo que se mueve:** carros chocones, sillas voladoras, barco, cabinas, carrusel y tablero levantado.

Detalle: [docs/ATRACCIONES_MALECON.md](docs/ATRACCIONES_MALECON.md).

## 3. Movimiento y animaciones

- **Barandas:** se saltan con una mano apoyada. **Rejas altas:** se trepan. **Carros** quietos o lentos: se pasa por encima del capó.
- **Cubrirse (Alt izquierdo):** tras un obstáculo bajo o contra una pared. Al apuntar, se asoma. La zona de impacto cambia con la postura.
- **Nado:** brazada, flotar y trepar al salir, en primera y tercera persona.
- **Paquete de animaciones de Meshy** adaptado a los 20 personajes: sprint, salto, nado, saltos de obstáculos, puerta y cobertura.
- **Novia, textura nueva:** hecha con Meshy a partir de una imagen de referencia (tela vieja y deshilachada, tono marfil) y puesta sobre las UV de siempre; el rig no cambió. Detalle y archivos de trabajo: [PROGRESO_PERSONAJE_3D.md](docs/personajes/PROGRESO_PERSONAJE_3D.md).
- **Casas del Cocora más anchas:** las fincas modulares v1 y v2, `finca_destructible` y la choza salen 1,3 veces más anchas (`casa.json` `{ "ancho": 1.3 }`, opción nueva de `tools/bake_casas_3d.mjs`); la altura no cambia. El espacio libre sobre la cabeza ya era de 2,4 a 4,5 m en las plantas bajas. Áreas pisables: choza 19→37 m², finca 75→133, modular v1 29→59, modular v2 42→89. Las 9 casas siguen colocándose en 24 semillas. Las puertas dobles pueden medir hasta ~2,4 m (se derriban con la jamba de su lado). Hubo que regenerar las huellas del mapa (`test/fixtures/mapFingerprint.golden.json` y `DEFAULT_MAP_FINGERPRINT`).
- **Árbol de niebla:** las mismas hojas con forma (1 918 → 2 660 triángulos; son 225 y no tienen versión lejana: en una vista de bosque el fotograma tarda ~11 % más). Los racimos de los dos árboles quedan dentro de su caja original, así no cambian de tamaño.
- **Árbol de selva:** hojas con forma (racimos recortados, `tools/build_jungle_leaves.mjs`; 2 998 → 2 782 triángulos) y raíces que siguen el terreno en pendiente (`client/js/world/treeRoots.js`, solo dibujo: la colisión no cambia). El hueco máximo bajo las raíces pasa de 3,2 a 0,8 m. La versión lejana del árbol no cambia.
- **Petro, hueco en la espalda del saco:** los cortes de la axila (los que evitan que el brazo arrastre la tela) dejaban ver el fondo al apuntar y correr. `character_daniel.glb` lleva ahora un forro por dentro (670 triángulos, pesos de columna, total 11 138) que lo tapa; las láminas no cambian (59). Queda una abertura pequeña al nadar.
- **El Pibe, machete en el cinto:** con la pantaloneta que vuela la hoja quedaba a 10-13 cm de la pierna; ahora `rigRegistry.js` le limita lo que sale la cadera (`holster.beltMaxOut`, 0,14 m) y queda a 1-8 cm. `measureHolsterFit` acepta esa excepción para cualquier personaje.
- **Cobertura baja sin asomarse:** los brazos son del clip `anim_cubrirse_bajo`; la guardia del arma ya no los aplasta (`tpCarry.js`, `coverLow`). Prueba de regresión del conjunto: `test/animPipeline.test.js`.

Archivos nuevos: `shared/physics/cover.js`, y en `client/js/player/`: `coverPose.js`, `tpVault.js`, `tpSwim.js`, `fpSwim.js`, `parkourClips.js`.
Detalle: [docs/ANIMACIONES_NADO.md](docs/ANIMACIONES_NADO.md) (incluye cobertura y saltos) y [docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md](docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md).

## 4. Vehículos civiles

- **Carros:** taxi, Spark GT, Tesla Model 3 y Suzuki Swift. **Motos:** AKT NKD, Bajaj Boxer, Suzuki Gixxer y Suzuki GSX-R.
- Interior visible solo en primera persona. Por fuera se ve la carrocería original.
- Reciben daño, echan humo y explotan como los demás vehículos.

Archivos: `shared/vehicles.js`, `client/js/world/vehicleModels.js`, `vehicleCabins.js`, `vehicles.js`.

## 5. Cámara

- La cámara en tercera persona no atraviesa paredes, árboles ni vehículos, y el follaje que tapa al personaje se desvanece.
- Cambio suave entre primera y tercera persona.
- En los carros con techo, los ojos quedan por debajo del techo.

Archivos: `client/js/player/camera.js`, `client/js/world/foliageFade.js`, `client/js/player/vehicleDriving.js`.
- Desde el avión, la caída, los helicópteros y las azoteas ya no parpadean el agua, las vías ni los pisos lejanos: el plano cercano de la cámara se aleja con la altura. Las olas se alisan a lo lejos.

Prueba: `test/nearPlane.test.js`. Archivos: `client/js/core/nearPlane.js`, `client/js/world/riverWater.js`, `client/js/world/treeLod.js`.

## 6. Bots

- La malla de navegación depende del mapa y de la semilla; antes el Malecón usaba la del Cocora.
- Cruzan por los puentes, evitan el río y salen trepando si caen.

Archivos: `server/nav/*`, `server/room/bots.js`.

## 7. Cada mapa con sus propias reglas

El botín, la tormenta, las bases de Equipos, la ruta del avión, el minimapa, la luz y el nivel del agua usan las medidas del mapa que se juega. Al empezar otra partida se borra el estado de la anterior.

Prueba: `test/mapasSeparados.test.js`.

## 8. Carga y rendimiento

- El mapa se arma al pulsar JUGAR. La partida espera hasta 60 s a quien todavía carga (`server/room/mapLoad.js`, `client/js/ui/mapLoading.js`).
- En el Malecón solo se dibujan las copias que ve la cámara (`client/js/world/maleconCulling.js`). Medido en una Intel UHD 620: de 6,5–10 FPS a 12,8–21.

## 9. Herramientas de práctica

Consola con `º` o `F2`, solo en Práctica: `carro tesla`, `moto gsxr`, `helicoptero`, `ir levadizo`, `ir <cx> <cz>`.

## 10. Pueblo atómico y Carguero en el selector de la sala

- Se eligen en "Mapa y clima" para Battle Royale, Equipos y Práctica, y quedan también como escenario de Resurgimiento.
- Tienen techo y paredes invisibles: se empieza en tierra, sin avión, vehículos ni paquetes aéreos, con una zona de su tamaño (`scenarioStorm`).
- Corregido: en el Pueblo, la mayoría de los regalos caía fuera de las paredes (venía de `main`).
- Corregido: al empezar en tierra la cámara miraba al lado contrario, también en Equipos y Resurgimiento.
- Corregido: Equipos no mandaba si era de día o de noche.
- Corregido (22 de diciembre de 2026): el Halcón MQ-X (tecla K) no servía en estos dos mapas. Orbita a 90 m y el techo invisible está a 40 m (`WALL_H`, tag `bounds`): el láser marcaba el techo y el misil estallaba contra él. Ahora el láser y las armas del Halcón atraviesan el techo y las paredes invisibles (`skipScenarioBounds` en `shared/drones.js`, filtro `skip` de `raycastVoxels`); las granadas y cohetes lanzados desde dentro siguen chocando con ellos. El Atlas X1 sí se detiene en el techo (es un choque de verdad).

Pruebas: `test/mapasPequenos.test.js`, `test/drones.test.js`.

## 11. Servidor en modo desarrollo

- `npm run dev` avisa en la consola que se reinicia solo y saca a los jugadores. Para jugar, `npm start`.
- Ya no salen los avisos falsos `sin malla para cocora:undefined`.

Prueba: `test/navAvisosWatch.test.js`. Archivos: `server/index.js`, `server/nav/navService.js`.

## 12. Contenedores nuevos del Carguero

- Contenedores de 9 marcas en pilas de 1, 2 y 3. Algunos están abiertos: se entra y hay un regalo. (La distribución actual, en la sección 15.)
- **Subir:** W + Espacio contra un contenedor lo trepa, de a un piso. Junto a cada pila de 3 hay una de 2, y junto a esta, una de 1.
- **Destruir:** solo con explosiones: un C4 pegado o dos cohetes. Los de arriba caen un piso, con quien vaya encima; quien esté debajo muere. El botín de la pila se acomoda.
- Cada partida y cada ronda empiezan con todos enteros.

Modelos: `npm run contenedores` (`tools/bake_contenedores.mjs`) los arma desde `Modelos 3D/Contenedores/`: de 11.500 a 474 triángulos, con los letreros derechos y sin rendijas.
Archivos: `shared/map/containers.js`, `shared/map/scenarios/carguero.js`, `server/room/containers.js`, `client/js/world/containers.js`, `shared/physics/vault.js`. Prueba: `test/contenedores.test.js`.

## 13. Reaparición en Resurgimiento

- Corregido: al morir, los jugadores se quedaban mirando y no volvían, aunque el servidor ya los había revivido (a los bots no les pasaba porque no tienen cliente). Venía así de `main`.
- `respawnOnFoot` (`client/js/player/respawn.js`) deja al jugador vivo y de pie en el punto nuevo. Lo llama `onResurgenceRespawn` en `main.js`, que ahora también corta la repetición de la muerte.
- La pantalla de eliminado dura 1,2 s en este modo; el resto de los 5 s se ve la repetición con la cuenta "Reapareces en…".
- Si la reaparición llega durante un corte de red, se aplica al reconectar (`onResumed`).
- Prueba: `resurgenceUi`.

## 14. Sol, Luna y nubes 3D con nubosidad variable

- **Sol 3D (`sol_pintura_3d.glb`)** visible en todos los mapas durante el **Modo Día**, quieto (por ahora sin el giro de sus rayos).
- **Luna 3D (`luna_pintura_3d.glb`)** visible en todos los mapas durante el **Modo Noche**, quieta (por ahora sin el pulso de sus estrellas) y con sombras lunares alineadas.
- **Nubes de niebla 3D (`nube_niebla_3d.glb`)** visibles **tanto de día como de noche** en todos los mapas mediante 3 `InstancedMesh` concéntricos (3 llamadas de dibujo en total), sombreadas de blanco/gris de día y plateado azulado a la luz de la luna.
- **Nubosidad variable («Mapa y Clima» en el lobby):** selector sincronizado en red (`Nubes variables`, `Poco nublado`, `Parcialmente nublado`, `Nublado`). En modo variable (`auto`) cambia determinísticamente por semilla de partida; en días nublados aumentan las nubes y la bruma y se atenúa el sol.

Modelos: `npm run ambiente` (`tools/bake_ambiente.mjs`) hornea los 3 `.glb` desde `Modelos 3D/Ambiente/` a `client/assets/models/environment/` (de 21,6 MB a 1,06 MB con WebP + `meshopt`, reduciendo la nube de 29.172 a 932 triángulos).
Archivos: `shared/maps.js`, `client/js/world/skyBodies.js`, `client/js/world/cocoraAssets.js`, `client/js/world/world.js`, `client/js/world/maleconLoader.js`, `client/js/world/maleconSouthEnv.js`, `client/js/world/lights.js`, `client/js/world/sky.js`, `client/index.html`, `client/js/ui/elements.js`, `client/js/ui/lobby.js`, `client/js/main.js`, `server/gameRoom.js`, `server/room/lobby.js`, `server/room/teams.js`, `server/validation.js`, `server/index.js`. Prueba: `test/ambienteCielo.test.js`.

## 15. Barco nuevo en el Carguero

- **Barco:** modelo nuevo, con torre de cuatro pisos y dos pisos bajo cubierta (cocina, baños, camarotes y sala de máquinas) que se recorren por dentro. Reemplaza al casco y la torre hechos en código. La cubierta sigue a 8,6 m del mar.
- **Choques:** salen de las cajas del propio modelo (unas 2.260), no de un bloque por torre o casco. Las escaleras se suben peldaño a peldaño.
- **Puertas:** 37, con su bisagra. Se abren con E o corriendo contra ellas (patada; solo en las del barco). Los 43 vidrios se rompen.
- **Contenedores:** 174 en 82 pilas (22 de uno, 28 de dos y 32 de tres), a lo largo y de través, en ocho bloques con pasillos. Doce abiertos. Las reglas de subir y destruir son las de la sección 12; una explosión bajo cubierta no los alcanza.
- **Marcha:** el barco no se mueve. Corren el mar y la espuma hacia popa, el horizonte se mece ±0,12°, el radar gira y la chimenea echa humo. Se inclina el mar, no la cámara, para no mover la puntería.
- **Suelo:** hay pisos bajo la cubierta, así que el terreno queda debajo de todos (`map.multiLevel`). `getGroundHeightAt(x, z)` sin altura da la cubierta; con altura, el terreno.
- **Bots:** su malla usa celdas de 20 cm y las escaleras como rampas (`map.navAgent`, `map.navRamps`). Suben y bajan por todos los pisos.
- **Rendimiento** (Intel UHD 620, 1280 × 720, calidad baja): mismo tiempo por fotograma que con el barco viejo y 93 contenedores, 30 FPS.

Modelo: `npm run barco` (`tools/bake_barco.mjs`) lo lee de `Mapas/Barco carguero _v1/cargo_ship_hull.glb` (4,3 MB) y deja `barco.glb` (0,65 MB).
Archivos: `shared/map/scenarios/ship.js`, `cargueroStacks.js`, `carguero.js`, `client/js/world/shipModel.js`, `seaPlane.js`, `server/nav/navGeometry.js`, `server/room/interactables.js`. Pruebas: `barcoPisos`, `carguero`, `contenedores`.

## 16. Jugadores invisibles y costo del cielo

- **Jugadores invisibles:** al morir se mira desde los ojos de otro jugador y su cuerpo se esconde (capa de dibujo 5). Al reaparecer en Resurgimiento o empezar otra ronda de Equipos, `resetSpectator` olvidaba a ese jugador sin devolverle el cuerpo, y quedaba invisible en ese navegador. Ahora llama antes a `releaseSpectatorPov`. Comprobado en Pueblo atómico con 7 muertes propias y 30 en total: ningún invisible.
- **Cielo (sección 14):** costaba de 1,7 a 3,6 ms por fotograma en todos los mapas (Intel UHD 620, 1280 × 720, calidad baja). Ahora cuesta de 0,1 a 1,3 ms: luz sencilla (Lambert), el sol y la luna solo se dibujan si están en cámara y, en calidades bajas, hay como mucho 30 nubes y sin la capa exterior.

Archivos: `client/js/player/spectator.js`, `client/js/world/skyBodies.js`. Pruebas: `spectatorFreeCam`, `ambienteCielo`.

## 17. Registro de errores

Lo que falla en el equipo de un jugador queda en el servidor, en `logs/errores-AAAA-MM-DD.log` (no va a git; se borra a los 14 días), y sale una línea en su consola. Cada aviso dice jugador, mapa, arma, si apuntaba, vista, posición, calidad, gráfica y memoria.

- **ERROR:** excepciones, promesas rechazadas y `console.error`, con el archivo y la línea.
- **CONGELADO:** el juego no respondió durante 2,5 s o más con la pestaña a la vista.
- **GRÁFICA:** se perdió el contexto WebGL.
- **CIERRE DE GOLPE:** se avisa cuando ese jugador vuelve a entrar desde el mismo navegador. También sale si se apagó el equipo.
- **SERVIDOR / SERVIDOR CAÍDO:** los errores del propio servidor.

Un error repetido se vuelve a mandar cada 30 s con su cuenta. Tope: 20 avisos por minuto y dirección, y 5 MB por día. `ERROR_LOG_DIR` cambia la carpeta.
Archivos: `client/js/core/errorLog.js`, `server/clientErrors.js`, `server/index.js`, `client/js/main.js` (situación), `client/index.html`. Prueba: `clientErrors`.

**Primer error encontrado con el registro** (17 de diciembre, Carguero, 4 jugadores): la pantalla se congelaba, sin cerrarse, al tener a la vista a otro jugador con el lanzacohetes RPG-7. La copia del cohete que va en la mano se quedaba con una geometría rota y el fotograma se cortaba antes de dibujar. Corregido en `client/js/player/avatarLod.js`. Prueba: `tpWeaponMerge`.

## 18. Pueblo atómico: aspecto nuevo

Referencia: `Mapas/Pueblo Atomico_v1/`. La distribución no cambia: mismas piezas, bases, salidas y los 118 choques de antes; los objetos nuevos se suman.

- **Texturas:** hechas en código, de 512 px, con relieve y rugosidad (`puebloTextures.js`): arena con ondas, asfalto con grietas y doble línea amarilla, concreto, césped, tablas, teja y madera. El tono va en los vértices.
- **Suelo:** lo dibuja `puebloGround.js`, no el terreno del valle (`groundStyle: 'pueblo'`, `drawGround: false`). Tiene aceras de 2 m, bordillos, 10 pasos peatonales, huellas de llantas y polvo. Las aceras cuentan como piso duro para las pisadas.
- **Casas:** mismos modelos del kit, repintados según el color de su paleta, con seis combinaciones pastel.
- **Objetos con choque** (`shared/map/scenarios/puebloProps.js`): 4 mesas de picnic y 2 juegos de cajas en los patios, 6 tendederos, 14 postes que alumbran de noche, 4 hidrantes, 9 buzones, un bus al norte, un sedán al sur y 4 torres por fuera de la reja.
- **Plantas:** árboles y matas del valle en `InstancedMesh`, con las alturas y los choques de los conos que reemplazan, y flores en las 13 materas.
- **Rendimiento** (Intel UHD 620, 1280 × 720, calidad baja, 7 bots): 59,9 FPS; el 99 % de los fotogramas en menos de 21,6 ms. En calidad baja el suelo va sin relieve.

Archivos: `client/js/world/pueblo{Textures,Ground,Models,Town}.js`, `scenarioPieces.js`, `groundCover.js`. Prueba: `puebloAtomico`.

## 19. Animaciones de los personajes (auditoría de animaciones)

Sobre `docs/auditorias/AUDITORIA_ANIMACIONES_PERSONAJES.md`. Lo ve todo jugador en tercera persona y lo ven los demás.

- **Perfil de esqueleto** (`client/js/player/rigProfile.js`, nuevo): al cargar cualquier personaje se detectan sus huesos (con alias), si tiene dedos, su pose de reposo (T o A) y la altura de la cadera. Un personaje nuevo solo necesita su `.glb` en `characterModels.js`.
- **Cadera:** los clips se anclan al reposo de cada cuerpo. Novia, Montaña, Guerrillero y Maga ya no corren corridos hacia atrás, y no hay tirón al pasar de correr a esprintar (antes 4 cm).
- **Saltar obstáculos y abrir puertas:** el arma va a la espalda y las manos al borde o a la manija. Trepar rejas y contenedores sube las dos manos al borde de arriba.
- **Cuerpo a tierra, plancha, crol y saltos:** la mirada ya no retuerce la columna; solo la cabeza mira arriba y abajo.
- **Abatido:** cuello, columna y manos con los nombres reales de los huesos (antes no se movían).
- **Aterrizaje** tras más de 0,6 s en el aire, **cobertura alta** asomándose a los dos lados (copia en espejo del clip), **empujón** al abrir una puerta corriendo a más de 6 m/s y **retroceso** del arma al disparar.
- **Caída libre y paracaídas:** parten de la misma pose en los 20 cuerpos.
- **Memoria:** 7 clips que el juego no usa ya no se adaptan a cada personaje.

Archivos: `client/js/player/` `rigProfile.js`, `clipRetarget.js`, `parkourClips.js`, `soldierClips.js`, `soldierAnimGraph.js`, `tpCarry.js`, `downedPose.js` y `soldierAvatar.js`. Pruebas: `rigProfile` (nueva), `tpCarry`, `parkourClips`, `soldierClips`.

## 20. Gran Malecón: horizonte en imagen y suelos

- **Horizonte:** el monte y la ciudad de afuera del mapa ya no son miles de árboles y cajas en 3D. Ahora es una banda pintada (monte costero cerca, la ciudad baja con torres detrás y la orilla de enfrente al otro lado del río), con bruma en la base; de noche se oscurece. En la vista del sur bajó de 4,5 a 3,5 millones de triángulos. Los árboles con choque de dentro del límite se quedan.
- **Vía de la Aleta:** la salida de la rotonda hacia la ciudad se dibuja recta desde los 6 m de la rotonda. El servidor la sigue viendo curva (`shared/` no se tocó): la recta no pisa ningún choque, y el pasto ya no crece encima.
- **Suelos:** adoquín beige y terracota (512 px) y asfalto gastado. El agua del río y los caños, algo más verdosa (ya tenía corriente y espuma).
- **Patio de contenedores (Calle 69):** el modelo corrugado del Carguero (CBFU y otras marcas) en lugar de cajas, en los mismos sitios y medidas.

Archivos: `client/js/world/maleconPanorama.js` (nuevo), `maleconBoundary.js`, `maleconLoader.js`, `maleconSouthEnv.js`, `maleconSouthIndustry.js`, `maleconSouthCity.js` y `riverWater.js`. Pruebas: `mapFingerprint`, `maleconMap`.

## 21. Balística y armas, fase 1

Fase 1 de [docs/DISENO_BALISTICA_Y_ARMAS.md](docs/DISENO_BALISTICA_Y_ARMAS.md) (sección 4). Cambia el balance: daño, chaleco y caída de la bala.

- **Zonas del cuerpo** (`shared/hitbox.js`): pecho 1, abdomen 0,92 (antes 1,1, más que el pecho), brazo 0,68, pierna 0,72.
- **Chaleco** (`shared/armor.js`): solo cubre pecho y abdomen. De cada bala, la parte `armorPen` del arma va directa a la salud y el resto al chaleco. `absorbWithArmor` recibe ahora la zona (`server/room/combat.js`).
- **Tabla de armas** (`shared/config.js`, tabla 2.2 B): daño, multiplicador de cabeza, velocidad (295 a 860 m/s), gravedad propia de cada bala (13,2; 12,5 las pesadas; 14,5 la escopeta) con `gravityScale` en 1, puesta a cero, caída de daño, `armorPen`, `penPower` (aún sin uso, para la fase 2) y `drawMs`. La escopeta tira 9 perdigones de 13,5.
- **Tiempo de sacar el arma**: al cambiar, el servidor guarda `weaponReadyAt` (`playerActions.js`) y no acepta tiros antes, con 80 ms de margen por la red. El cliente espera lo mismo (`weapons.js`). Los bots no pasan por ese control.
- **RPG-7**: crucero de 72 a 92 m/s (`shared/heavyFlight.js`).
- **Machete**: 38 de daño, 45 a las puertas (`doorDamage`) y nada al tanque (`armoredImmune`).
- **M2 .50**: cada tiro le quita 14 a un fragmento de casa destructible (`houseChunkDamage`, `erodeHouseChunk` en `server/room/interactables.js`). Al llegar a 0 cae como con una explosión.
- No se hizo: el cuchillo con 34 de daño y 340 ms. Las variantes del machete solo cambian el modelo y no tienen estadísticas propias.
- Pruebas: `balisticaFase1` (nueva); `armor`, `hitbox`, `armasMirasBalistica` y `armasV1` actualizadas a los valores nuevos.

## 22. Balística y armas, fase 2: balas con tiempo de vuelo

Fase 2 de [docs/DISENO_BALISTICA_Y_ARMAS.md](docs/DISENO_BALISTICA_Y_ARMAS.md) (2.3, 2.4 y sección 4). Las balas dejan de ser instantáneas.

- **`shared/bulletSim.js`** (nuevo, puro): `BulletPool` de 256 balas en arrays planos con *swap-remove*, avance por la parábola exacta y barrido de la cuerda entre P(t) y P(t + 50 ms). También trae la regla de perforación de un salto. `shared/ballistics.js` saca la velocidad de salida a `bulletLaunchVelocity`, la misma para el pool y para `computeBulletPath`.
- **`server/room/bullets.js`** (nuevo, métodos de la sala):
  - Al disparar, el primer tick (15–43 m) se resuelve en el acto con el rebobinado de siempre; lo que sigue volando avanza en `updateBullets` en cada tick.
  - Los blancos se prueban en `now − ping` (hasta 300 ms): quien dispara solo adelanta la mira por el vuelo de la bala.
  - Los perdigones de un mismo tiro que caen en el mismo tick se suman en un golpe.
- **`server/room/combat.js`**: el bucle de rayos pasó a `bullets.js`. `SHOT_FIRED` sale en el acto con el impacto calculado (para la trazadora). Si la bala cae en otro sitio porque alguien se cruzó o se apartó, `BULLET_IMPACT` lo corrige y el cliente dibuja el impacto real (`main.js` → `onBulletImpact`).
- **Perforación** (un salto por bala):
  - Vidrio: lo atraviesa toda bala (0,85–1× de daño). Antes paraba hasta la .338.
  - Contraventana: penPower 1 o más (0,65–0,85×).
  - Puerta, baranda de balcón y cerca de madera: penPower 2 o más (0,55–0,85× y −25 % de velocidad).
  - Lo demás para la bala.
- **Bots** (`bots.js`): ya no tiran recto. Suben la mira lo que cae la bala (`bulletDropAt`) y se adelantan por el vuelo, con un error según la dificultad.
- **Costo:** con 84 balas en el aire a la vez, `updateBullets` tarda 2,2 ms por tick de media y 4 ms en el p95. El cliente no dibuja nada nuevo. El pool no asigna memoria por bala; `raycastVoxels` sigue creando su objeto de resultado en cada tramo, como antes.
- **Falta (fase 3):** la trazadora todavía se dibuja entera al disparar, no viaja.
- Pruebas: `bulletSim` (nueva).

## 23. Balística y armas, fase 3: trazadoras viajeras, impactos por material y sonido a 343 m/s

Fase 3 de [docs/DISENO_BALISTICA_Y_ARMAS.md](docs/DISENO_BALISTICA_Y_ARMAS.md).

- **Trazadora viajera** (`client/js/world/effects.js`, `sky.js`, `world.js`):
  - Antes era una línea entera de 80 ms. Ahora es un segmento ámbar (#fcd34d) de v₀ × 22 ms que recorre la parábola exacta entre la boca y el impacto, a la velocidad del arma.
  - Va en el mismo `LineSegments` de siempre, una llamada de dibujo, y no crea objetos por fotograma. El pool pasa de 36 a 128.
  - Silenciada y subsónica (pistola, revólver, MP5, escopeta): casi transparente.
  - El machete y la repetición siguen con la línea entera.
- **Impacto al llegar la punta** (`main.js` → `bulletImpactAt`): el hueco, el polvo o la sangre y su sonido salen cuando la trazadora toca. Si una trazadora se reutiliza antes de llegar, su impacto sale en ese momento. `BULLET_IMPACT` usa la misma función.
- **Impactos por material** (`client/js/world/gunFx.js`, con el material de `decals.js` / `sfxRegistry.impactMaterial`):
  - Agua: salpicadura blanca donde la bala cruza la superficie, sin hueco.
  - Metal (vehículos, contenedores): chispas vivas, sin polvo.
  - Madera: astillas marrones.
  - Tierra y pasto: polvo oscuro.
  - Piedra: lo de antes, con menos chispas.
  - Vidrio: esquirlas claras.
  - Cada astilla toma el color de su material (color por instancia); las chispas y el polvo no pasan de los 4 sprites de antes. Se quitaron los objetos temporales de las vainas, astillas, chispas y humo.
- **Sonido** (`client/js/audio/audio.js`, `shotMix.js`, `sfxEngine.js`):
  - El disparo ajeno se agenda en el reloj de audio a d / 343 m/s, hasta 1,2 s, con eco exterior pasados 65 m.
  - El chasquido de la bala suena cuando pasa de verdad (`ca.t × tiempo de vuelo`). Primero llegan el chasquido y el impacto, luego el disparo.
  - Lanzadores y silenciados también esperan su sonido.
- **No existía:** el límite adaptativo de 55 m del diseño. `MAX_FX_DISTANCE` sigue en 90 m fijos.
- **Medido en Práctica:**
  - Una ráfaga de M60 sintética: 422 → 423 llamadas de dibujo, 39,5 → 41,5 FPS; las 42 trazadoras dispararon su impacto.
  - Los impactos a 35 m suman lo mismo que antes o menos (piedra +23, metal +4).
- Pruebas: `shotMix` (retardo y eco); `audioEngine` ajustada al retardo.

## 24. Balística y armas, fase 4: bloom, dispersión de cadera, escopeta circular y retroceso

Fase 4 de [docs/DISENO_BALISTICA_Y_ARMAS.md](docs/DISENO_BALISTICA_Y_ARMAS.md).

- **Bloom** (`shared/spread.js` → `bloomAfterShot`, `decayBloom`):
  - Cada disparo abre el cono de los siguientes hasta un tope por arma. Al dejar de disparar se recupera de forma exponencial (τ = 0,28 s).
  - Una ráfaga larga del M4 de cadera abre el cono ×1,7; apuntando pesa el 40 %.
  - El cliente lo lleva en `weapons.js`, que lo pone a cero al cambiar de arma; la cruz lo muestra.
- **Dispersión de cadera:** +0,018 el M4, +0,022 el AK y +0,032 la M60. El francotirador pasa de 0,05 a 0,07 para seguir siendo claramente peor sin mira.
- **Escopeta:**
  - El cliente manda `ads` en el disparo; pasa por `validation.js` y `combat.js` lo usa como `shooter.adsShot`. Apuntando, el patrón se cierra.
  - Los 9 perdigones van en patrón circular (`pelletOffset`): 2 en un anillo interior y 7 en el exterior, girado al azar en cada tiro, con un poco de juego. Ya no quedan huecos en el centro.
- **Retroceso** (`shared/recoil.js`, `weapons.js`):
  - Cuerpo a tierra ×0,52, mejor que agachado (0,8), y ×0,38 con bípode (M60 y francotirador: `proneMult` en `RECOIL_PATTERNS`).
  - Moviéndose a más de 1,2 m/s o en el aire, ×1,22.
- **Medido en Práctica:** 12 tiradores simulados alrededor del jugador, con fusiles, M60, MP5, escopeta, pistola y francotirador (792 disparos en 8 s): 38,6 FPS contra 38,2 sin disparos, sin más llamadas de dibujo (407 contra 421 de media) y sin errores.
- Pruebas: `dispersionRetroceso` (nueva); `hitbox` ajustada al M4 de cadera.

## 25. Personajes: misma altura de cabeza y registro de excepciones (auditoría de skins, fase P0)

Informe: [AUDITORIA_INDIVIDUAL_SKINS.md](docs/personajes/AUDITORIA_INDIVIDUAL_SKINS.md).

- **Escala sin sombrero ni pelo.** Antes la caja completa del cuerpo medía 1,78 m, así que el sombrero de la paisa la dejaba 11 % más baja y el de furina la agrandaba ×1,148. Ahora el hueso `head_end` queda a 1,744 m en los 20 personajes (`bodyScale` en `soldierAvatar.js`). Sin `head_end` o con `heightFrom: 'box'` se usa la caja de antes.
- **`client/js/player/rigRegistry.js`** (nuevo): excepciones opcionales por skin (`heightFrom`, `scaleOverride`, `family`, `fingers`, `hipsRest`, `handMount` ya aplican; `bodyOffsetZ` y `reachScale` están reservados y aún no los usa nadie). Un personaje nuevo sigue necesitando solo su `.glb` y una línea en `characterModels.js`. Hoy solo trae La Garra (`fingers: false`). No se movió ningún `.glb`.
- **Centro de palma** (`palmMeasure.js`, nuevo): descarta los vértices que se apartan de lado (mangas anchas). La empuñadura de la novia pasa de 4,6 a 3,3 de lado. El recorte de «60 % hacia el antebrazo» quedó **desactivado** (`PALM_KEEP_FRACTION = 1`): movía la empuñadura de todos 3,5 cm hacia los dedos, incluido el soldado base, y no acercaba a la novia ni a la ejecutiva al base. Sigue pendiente su palma corta (~8,5 frente a 12,9 del base).
- **Herramientas**: `tools/lib/avatarNode.mjs` ahora carga los 20 cuerpos (antes 15 de ellos caían al soldado base y salían con sus números) y `skinStretch.mjs` mide también `vault`, `trepar` y `abatido`. Con los cuerpos reales, el peor estiramiento es el de la novia (215 láminas, 22 cm), seguida de la paisa (80) y Petro (67).
- Pruebas nuevas: `test/rigRegistry.test.js`.

## 26. Personajes: reparación de pesos y limpieza de .glb (auditoría de skins, P1 y P2)

Detalle y tabla antes/después: [PROGRESO_AJUSTES_SKINS.md](docs/personajes/PROGRESO_AJUSTES_SKINS.md).

- **Pesos reparados** (`tools/fix_skin_weights.mjs`) en novia, drifter, guerrillero, Petro, montana, pibe y ejecutiva. Mejoran, pero ninguna llega a la meta de ≤ 12 láminas y ≤ 10 cm (solo el máximo de ejecutiva). Lo que queda viene de la falda (novia), de la pose de trepar (drifter, montana) y de la malla de pocos triángulos (paisa, guerrillero).
- **`bodyOffsetZ`** (novia, montana, guerrillero, maga) lleva el cuerpo hacia atrás en `soldierAvatar.js`; **`reachScale`** multiplica lo que se adelanta la clavícula de apoyo (paisa y maga mejoran; los demás no).
- **`tools/ajustes_skins_p2.mjs`** (nuevo): neblina y pibe a ≤ 25 000 triángulos, sin clips sueltos en los 3 uniformes y `doubleSided: false` en los cuerpos cerrados. Los `.glb` cambiaron de contenido, no de ruta.
- Pruebas: `rigRegistry.test.js` (registro, triángulos y clips), `skinStretch.test.js` (límites) y `reviveDistance.test.js` (la regex del cuerpo admite `bodyOffsetZ`).

## 27. Banco de capturas de los personajes

- `node tools/capture_personajes.mjs <carpeta> [--poses a,b] [--ids novia,maga] [--vistas frente,lado,espalda]` (`tools/capture_personajes.html` + `.mjs`): los 20 cuerpos reales con sus clips en 22 posturas (idle y apuntar con fusil y pistola, caminar, sprint, agachado, cuerpo a tierra, saltar, deslizar, vault, trepar, nadar, abatido, curarse, recargar, caída libre, paracaídas y 4 bailes). Una imagen por postura, vista y grupo de 5 personajes, más `index.html`. Luz neutra: no reproduce el contorno ni las sombras del juego. Salida en `capturas/` (ignorada por git).

## 28. Huesos colgantes de falda (prototipo, sin aplicar a ningún personaje)

- `client/js/player/secondaryBones.js` (nuevo, con prueba): un resorte mueve los huesos `Skirt_0..N` de un cuerpo (punta que queda atrás con el movimiento, giro máximo, gravedad suave); `soldierAvatar.js` lo llama al final de `applyProceduralPose`. Un cuerpo sin esos huesos no paga nada.
- `tools/add_skirt_bones.mjs` (nuevo): añade los huesos a un `.glb` y reparte parte de los pesos de la falda. **Probado en la Novia y descartado**: con solo 20 % de peso en los huesos nuevos, las láminas de piel pasaban de 145 a 767 (de 16 a 58 en reposo), aun con los huesos quietos. El `.glb` de la Novia quedó como estaba. Un reparto automático por altura y sector no basta: el peso de la falda hay que pintarlo a mano.

## 29. Blender para pulir personajes (herramientas)

- Blender 4.5 LTS instalado con winget (`C:\Program Files\Blender Foundation\Blender 4.5\blender.exe`). No lee `EXT_meshopt_compression`: `tools/blender/convertir.mjs abrir|cerrar` descomprime el `.glb` del juego para Blender y lo vuelve a comprimir.
- `tools/blender/inspeccionar.py`: informe de malla, triángulos, influencias por vértice y pesos sin repartir (`blender -b --python tools/blender/inspeccionar.py -- plano.glb salida.json`). Los 20 cuerpos no tienen vértices sin peso ni con suma distinta de 1; la Novia es la que más vértices tiene con 4 influencias (51 %).
- **Experimental, sin aplicar:** `pesos_automaticos.py` (pesos por calor de Blender, en una copia soldada de la malla) y `aplicar_pesos.mjs` (los mezcla con los del juego). En la Novia los pesos por calor dieron 4 000 láminas y estiramientos de más de 1 m (el calor asigna la tela a huesos lejanos), así que no se usan. Los `.glb` del juego no cambiaron.
- `tools/blender/vestido_corto.py`: corta el vestido de la Novia a la rodilla y le genera piernas y pies sencillos con pesos. Funciona (se anima), pero las piernas salen como cajas blancas y las láminas no bajan (150 frente a 145). No aplicado.
- `tools/blender/abrir_personaje.py` (abre un personaje en Blender con los huesos al tamaño real, sin la esfera del importador, o lo guarda en un `.blend`), `exportar_pose.mjs` + `aplicar_pose.py` (reproducen en Blender una pose del juego, p. ej. «curarse»), `injertar_pesos.mjs` (pasa pesos pintados en Blender a una sola zona) y `medir.mjs` (mide un `.glb` exportado, postura por postura, junto a una referencia). Con ellos se probó a mano a Petro: pintar más peso de brazo en las axilas empeoró el estiramiento (31 cm frente a 15); el `.glb` del juego no cambió.
- [ENCARGO_ARTISTA_3D.md](docs/personajes/ENCARGO_ARTISTA_3D.md): lo que queda por hacer a mano en Blender, con reglas del juego, orden de trabajo y cómo comprobarlo.

## 30. Color de la Novia

- `colorScale` en `rigRegistry.js` (0,5 para la Novia) oscurece el color del cuerpo en `soldierAvatar.js`. Con el vestido casi blanco, el sombreado toon del juego lo quemaba y se veía una silueta lisa; ahora se distinguen los pliegues del vestido y del velo. Se verificó en el lobby del juego. Se puede subir hacia 0,6 si se prefiere más blanco.
- El fusil que cruza la cara de Pibe al apuntar no es un fallo de su pose: todos apuntan igual y su melena rizada es la que choca con la culata. No se tocó.

## 31. Borde de silueta en los personajes (calidad alta)

- `client/js/player/charOutline.js` (nuevo): segunda copia de la malla con piel, con las caras al revés y empujada 1 cm a lo largo de las normales, en casi negro. Comparte geometría y esqueleto con el cuerpo y el material es uno solo. `soldierAvatar.js` la añade en los avatares ajenos cuando el preset lleva `outline: true`, que hoy solo es **alta** (`core/quality.js`). El avatar propio no la lleva (su material se funde al acercar la cámara).
- Cuesta un segundo dibujo de cada cuerpo (hasta 25 000 triángulos más por jugador cercano): por eso no está en media. Con WebGPU no tiene efecto (no usa `onBeforeCompile`); la copia queda tapada por el cuerpo. No se midió en una GPU real.
- Hallazgo: el postproceso ya incluía bloom, saturación, contraste y viñeta (`core/postFx.js`, calidades media y alta); no se tocó.
- `tools/capture_personajes.mjs` acepta `--calidad alta` para ver el borde.

## 32. Halcón MQ-X: mira fija en el suelo (22 de diciembre de 2026)

Antes el ratón movía la cámara de la torreta y el clic disparaba a donde apuntaba el láser en ese instante; como el dron orbita a 30 m/s, el punto se corría solo y costaba acertar. Ahora:

- **La mira es un punto del suelo** que la torreta sigue sola mientras el dron da la vuelta: el suelo se queda quieto en pantalla y lo que gira es el horizonte. El ratón corre ese punto por el suelo (arriba = más lejos del dron, derecha = derecha), a la velocidad que giraría la cámara a esa distancia, partida por el zoom.
- **Clic derecho fija** el punto donde pega el láser (se queda quieto aunque se mueva la mira; la mira se pone verde y se ve un anillo rojo en el suelo) y vuelve a soltarlo. **Clic izquierdo:** sin punto fijado dispara uno a la mira; con punto fijado lanza la ráfaga.
- **Shift: vista cenital** desde encima de la mira, con el norte arriba, mientras se tiene pulsado.
- Se entra con zoom 2×.
- **Ráfaga en línea (clic o F).** Con un punto fijado, el Halcón suelta hasta tres misiles (o las bombas que queden) que caen en línea recta desde el punto fijado hacia donde está la mira, a 10 m uno del otro y cada 0,35 s, «caminando» por el suelo. Las marcas pequeñas en el suelo enseñan dónde caerán los demás (tantas como armas queden). Para volver a tirar de uno en uno hay que soltar el punto.
- **Sin el fuselaje delante:** mientras se mira desde la torreta, el Halcón propio no se dibuja (antes tapaba la parte de arriba de la vista al mirar hacia delante). Los demás jugadores lo siguen viendo, y al salir de la cámara vuelve a verse (`hiddenDrone` y `showOwnDrone` en `droneControl.js`). El Atlas no cambia.
- **Fijar un blanco:** si al fijar hay un enemigo a menos de 6 m del láser (8 m un vehículo con alguien dentro, 14 m un dron), el punto lo sigue y el misil lo persigue como el Javelin (`HALCON_LOCK_RADIUS`, `followHalconLock`). En la ráfaga solo persigue el primero. Si la mira está pegada al punto, la línea sigue la dirección del dron al punto. Mientras dura la ráfaga no se dispara otra cosa (`HALCON_SALVO`, `stepSalvo` en `server/room/drones.js`; `DRONE_FIRE` lleva `salvo`, `dx`, `dz`).
- Servidor: `aimX`, `aimZ`, `aimY` y `lock` en el Halcón (`server/room/drones.js`: `handleDroneInput`, `halconLaserPoint`, `updateHalconAim`, `handleDroneFire`). La instantánea lleva `aimY` (caliente) y `lock` (frío): `DRONE_HOT_FIELDS`, `DRONE_COLD_FIELDS`, `DRONE_COLUMNS`. El cliente (`client/js/player/droneControl.js`) manda la mira 20 veces por segundo y el disparo solo lleva el arma.
- **Torreta .50 (tecla 4, 23 de diciembre de 2026):** 500 balas, 10 por segundo mientras se tiene el clic, a la mira o al punto fijado (si sigue a un blanco, las balas van a donde está). 40 de daño por bala (la M2 del suelo hace 25), 1,5× en la cabeza, sin caída y con un poco de dispersión (unos 50 cm a 130 m). Son las balas con vuelo del juego (`HALCON_GUN` en `shared/drones.js`, `stepHalconGun` en `server/room/drones.js`): dañan vehículos, drones, puertas, ventanas y muros como la M2, el blindaje y el escudo las frenan igual, y la baja se anuncia como de la M2. El disparador viaja en `DRONE_INPUT` (`trigger`) y cada bala sale en `SHOT_FIRED` con `droneId`. El Halcón ya no se retira al gastar misiles y bombas si le quedan balas.
- Táctil: el botón de disparar tira a la mira (con la torreta, mientras se mantenga); el botón de cambiar arma llega a la torreta; no hay botón para fijar todavía (ver Pendientes).

**Drones en todos los modos y mapas (22 de diciembre de 2026).** Antes solo se conseguían en los regalos del árbol de Navidad del Cocora (y como bono por baja), y en Resurgimiento estaban prohibidos (`dronesAllowed`). Ahora:

- Resurgimiento, Equipos, Práctica y Battle Royale permiten desplegarlos y reciben el bono por baja (modo TEST).
- Los mapas sin árbol (Gran Malecón, Pueblo atómico, Carguero) reparten los mismos tres regalos (un Halcón y dos Atlas) junto a puntos de botín, separados entre sí (`spawnDroneGifts` en `server/room/loot.js`, marcados con `droneGift`). Por equipos van en los puntos más cercanos al centro entre las dos bases. En Equipos se reponen en cada ronda con el botín.
- Los escenarios siguen sin avión, vehículos ni paquetes aéreos; el Atlas se detiene en su techo invisible y el Halcón orbita por encima.

Pruebas: `test/drones.test.js`, `test/droneHandoff.test.js`, `test/snapshotCodec.test.js`, `test/resurgence.test.js`.

## 33. Fusión de main en la rama (23 de diciembre de 2026)

Commit `7cf8499`, sin subir. De `main` llegan la primera persona, el machete, el sonido, la consola y el campo de pruebas, y salen los vehículos militares. En los choques:

- Se conservan de la rama las balas en vuelo, las trazadoras viajeras, la espera al sacar el arma y el eco del disparo ajeno lejano.
- De `main`: color de las trazadoras, efectos de impacto por material, capas del disparo propio y El Pibe rehecho.
- El comando `dron` de la sección 32 ahora está en la consola nueva (`ui/consoleCommands.js`), y la torreta del Halcón suena con `audio.playShot`.
- Huellas del mapa regeneradas.
- El Pibe rehecho tiene 27 225 triángulos: en `test/rigRegistry.test.js` su límite sube a 28 000 (los demás siguen en 25 000).

## Resumen de la línea de trabajo de personajes (auditoría de skins)

Ver [AUDITORIA_INDIVIDUAL_SKINS.md](docs/personajes/AUDITORIA_INDIVIDUAL_SKINS.md), [PROGRESO_AJUSTES_SKINS.md](docs/personajes/PROGRESO_AJUSTES_SKINS.md) y [ENCARGO_ARTISTA_3D.md](docs/personajes/ENCARGO_ARTISTA_3D.md). Lo que queda: pesos, falda y pelo de varios personajes necesitan trabajo manual de un artista; ningún método automático probado (reparto por sectores, pesos de Blender, suavizado de brazos) mejoró la piel.

## 32. Migración del servidor a Rust: fase 1a

No cambia el juego. Mide los riesgos de la fase 1 ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1a»).

- **Rapier:** el de Rust (`rapier3d 0.36.1`) da los mismos 200.000 rayos que el WASM del juego en los cuatro mapas. El servidor de Node sigue en JavaScript hasta la fase 2.
- **Matemáticas:** `cocora-math` reproduce bit a bit el ruido de `shared/math.js` y 17 de las 21 funciones de `Math` que usa `shared/`. `sin`, `cos`, `pow` y `atan2` de V8 no se pueden reproducir, así que `shared/` usa ahora las suyas (`shared/detMath.js`, puerto de `libm`), iguales bit a bit en Node, navegadores y Rust. Cambia 288 llamadas en 36 archivos de `shared/`; los mapas se mueven como mucho 1,1·10⁻¹¹ m. ESLint prohíbe `Math.sin`, `Math.cos`, `Math.pow`, `Math.atan2` y `**` en `shared/`.
- **`Math.pow` difería entre sistemas:** V8 usa el de la biblioteca C, así que un servidor Linux y un cliente Windows podían generar los objetos del mapa con un ULP de diferencia (esperado; medido solo en Windows con Node 24). Con `dpow` ya no.
- **WASM desde Node:** `npm run wasm` compila `rust/cocora-wasm` en `shared/wasm/` (no va a git). Da lo mismo que JS y, para el ruido, tarda el doble.

Se regeneró `test/fixtures/mapFingerprint.golden.json` (cambian `colliders`, `exclusion` y `props` en un ULP). Esas 3 pruebas fallaban en Linux; si la causa era `Math.pow` o `Math.sin`, ahora deberían pasar (sin comprobar en Linux).

Archivos: `shared/detMath.js` (nuevo) y 36 archivos de `shared/` que lo usan, `eslint.config.js`, `rust/cocora-math/src/{js,noise,grid,geom}.rs`, `rust/cocora-rapier-paridad/`, `rust/cocora-wasm/`, `tools/rust/{vectoresMath,vectoresRuido,escenaRapier,compilarWasm}.mjs`, `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml`, `detMath`, `cocoraWasm` y `mapFingerprint`.

## 33. Migración del servidor a Rust: fase 1b

No cambia el juego. El crate nuevo `rust/cocora-map` genera el terreno base del Valle del Cocora y el cauce del río igual que `shared/`, bit a bit ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1b»).

- Misma malla de alturas y superficies en cinco semillas, mismas consultas de suelo y mismo nivelado de plataformas (incluidas las 25 del mapa por defecto).
- Rust la genera en 63 ms; Node, en 197 ms. Desde Node, el WASM tarda unos 65 ms.
- Los datos que lee el terreno se hornean con `node tools/rust/hornearValle.mjs`. El CI avisa si quedan viejos, y también si alguien cambia el terreno en `shared/` sin cambiar el puerto.
- La fase 1 tiene ahora seis subfases: la 1c son las estructuras y props del Valle.

Archivos: `rust/cocora-map/`, `rust/cocora-wasm/src/lib.rs`, `tools/rust/{hornearValle,vectoresValle}.mjs`, `test/cocoraWasm.test.js`, `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 34. Migración del servidor a Rust: fase 1c-1

No cambia el juego. `rust/cocora-map` arma ahora también las estructuras del Valle del Cocora igual que `shared/map/buildings.js`, bit a bit ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1c-1»).

- Cuevas, puentes, plaza con el árbol de Navidad, troncos, ruinas, monumento, cráter con el helicóptero, edificaciones de época y casas destructibles con puertas, vidrios, contraventanas y botín, más los acantilados finales. En cinco semillas son iguales las 22 secciones del contexto y toda la traza de mutaciones (cada caja, cilindro, nivelado, exclusión y botín, en el mismo orden).
- También los índices espaciales de colisiones y exclusión, `toFixed` y `getGroundHeightAt` con los puentes (con tramos caídos).
- Rust arma las estructuras en 29 ms; Node, en 66 ms.
- Los datos grandes (proxys de colisión, casas, puentes y eventos) se hornean a un binario, `rust/cocora-map/datos/estructuras.bin` (307 KB), con `node tools/rust/hornearValle.mjs`. El CI avisa si queda viejo y si alguien cambia las estructuras en `shared/` sin cambiar el puerto.
- La 1c quedó partida en dos; la 1c-2 está en la sección 35.

Archivos: `rust/cocora-map/` (`src/{huella,datos,espacial,ayudantes,contexto}.rs`, `src/estructuras/`, `datos/`), `rust/cocora-math/src/js.rs` (`to_fixed`), `rust/cocora-wasm/src/lib.rs`, `tools/rust/{huellaValle,hornearValle,vectoresValle,vectoresMath}.mjs`, `test/cocoraWasm.test.js`, `.github/workflows/rust.yml`, `.gitattributes` y `.gitignore` (las trazas de `rust/cocora-map/tests/data/trazas/` no van a git). Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 35. Migración del servidor a Rust: fase 1c-2

No cambia el juego. `rust/cocora-map` arma ahora el mapa completo del Valle del Cocora: el mismo que `generateMap(seed, 'cocora')`, bit a bit ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1c-2»). Con esto la fase 1c queda cerrada.

- Los props de `shared/map/props.js`: rocas, cercas, cobertura, vegetación, fauna, bancos, faroles, senderos y escalinatas. En cinco semillas son iguales las 27 listas, las colisiones, las exclusiones, los arbustos de sigilo, la fauna y toda la traza de mutaciones.
- Las formas de las rocas y los troncos (`rockShape.js`, `natureColliders.js`), cuyos contornos se hornean con `node tools/rust/hornearValle.mjs`.
- El mapa armado (`assembleMap`), con sus consultas de piso, agua, arbustos, botín (con `resolveSlidingHorizontal`) y bloques. El hash del mapa entero, que incluye 3.500 respuestas de esas consultas, es el mismo que en Node.
- Rust arma el mapa completo en 97 ms; Node, en 264 ms.
- El CI vigila también `props.js`, `rockShape.js`, `natureColliders.js`, `mapGen.js`, `mapRegistry.js`, `maps.js`, `physics/collision.js`, `sights.js` y `suppressor.js`.

Archivos: `rust/cocora-map/` (`src/{formas,deslizar,mapa,contexto}.rs`, `src/props/`, `src/valle_datos.rs` generado), `rust/cocora-wasm/src/lib.rs` (`valle_huella_mapa`), `tools/rust/{huellaValle,hornearValle,vectoresValle}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 36. Migración del servidor a Rust: fase 1d-1

No cambia el juego. `rust/cocora-map` arma ahora los dos escenarios pequeños, Pueblo atómico y Carguero, iguales bit a bit a los de `generateMap` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-1»). La fase 1d se partió: el Gran Malecón queda para la 1d-2.

- Los datos de los escenarios (modelos del Pueblo, contenedores y barco) se hornean con `node tools/rust/hornearEscenarios.mjs`.
- Pueblo atómico: casas, cercas, árboles, objetos, choques, paredes del borde, zona y botín.
- Carguero: el barco con sus puertas y vidrios, las pilas con la marca de cada contenedor, el suelo con y sin `refY`, las salidas de cada bando y el botín.
- En cinco semillas son iguales todas las secciones y 3.600 respuestas de las consultas, y con ellas el hash del mapa.
- Las consultas del mapa pasaron a un rasgo común (`ConsultasMapa`) que usan el Valle y los escenarios.
- Rust arma el Pueblo en 0,6 ms y el Carguero en 2,9 ms; Node, en 24 ms y 16 ms.
- El CI vigila también `shared/map/scenarios/` y `shared/map/containers.js`.

Archivos: `rust/cocora-map/` (`src/consultas.rs`, `src/escenarios/` con `datos.rs` generado, y cambios pequeños en `mapa.rs`, `espacial.rs`, `terreno.rs` y `lib.rs`), `rust/cocora-wasm/src/lib.rs` (`escenario_huella_mapa`), `tools/rust/{huellaEscenarios,hornearEscenarios,vectoresEscenarios}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 37. Skills del proyecto para Claude Code

No cambia el juego. En `.claude/skills/` quedan seis skills para que los Claude de todos los desarrolladores trabajen igual. Claude las carga solo cuando la tarea es de su tema:

- `cocora-desarrollo`: convenciones (idioma, módulos, encabezados, JSDoc, constantes), código limpio, reglas de mapas y cómo cerrar una tarea y escribir un commit.
- `cocora-arquitectura`: servidor autoritativo, `shared/` determinista y los patrones en uso: sala por mezclas, tick fijo, predicción y reconciliación, validación en el borde, registros, generadores por pasos, índices espaciales e instancias. Trae recetas para una acción nueva, un dato de la instantánea, un objeto del mapa y un mapa nuevo.
- `cocora-dependencias`: las librerías consolidadas del proyecto y qué revisar antes de agregar o actualizar una (npm o crate).
- `cocora-pruebas`: `node:test`, nombres de las pruebas, pruebas inestables, Playwright y verificación en el navegador.
- `cocora-rust-paridad`: reglas para portar a Rust bit a bit y cómo se demuestra la igualdad.
- `cocora-assets-3d`: ambientación de época, modelos reales, créditos, optimización y colisión horneada.

`.claude/` entra a git salvo `launch.json` (tiene la contraseña de admin de pruebas) y `settings.local.json`, que quedan en `.gitignore`. `CLAUDE.md` dice cuándo usar cada skill.

## 38. Migración del servidor a Rust: fase 1d-2a

No cambia el juego. `rust/cocora-map` arma ahora los sectores Central y Norte del Gran Malecón, iguales bit a bit a los de `generateMaleconMap` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2a»). El Malecón se partió en tres: siguen la Zona Sur (1d-2b) y el mapa unido (1d-2c).

- Los datos del Malecón se hornean a `rust/cocora-map/datos/malecon.bin` con `node tools/rust/hornearMalecon.mjs`.
- Central y Norte: barandas, miradores, muro de la orilla, palmeras y mangles, destructibles, Luna del Río, carrusel, botín, rejillas y las consultas propias del Malecón.
- El reloj de atracciones mueve las cabinas y los caballos igual que en JS.
- En cinco semillas son iguales las 43 secciones y 3.249 respuestas de las consultas, y con ellas el hash del mapa.
- `deslizar_horizontal` recibe ahora el `worldHalf` del mapa (el Valle pasa el suyo).
- Rust arma cada sector en 2,3 ms; Node, en 8 a 9 ms.
- El CI vigila también `shared/map/malecon*.js`, `ferrisRide.js` y `shared/fruitTrees.js`.

Archivos: `rust/cocora-map/` (`src/malecon/`, `datos/malecon.bin` generado, y cambios pequeños en `datos.rs`, `deslizar.rs`, `consultas.rs`, `espacial.rs` y `lib.rs`), `rust/cocora-wasm/src/lib.rs` (`malecon_sector_huella`), `tools/rust/{huellaMalecon,hornearMalecon,vectoresMalecon}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 39. Migración del servidor a Rust: fase 1d-2b-1

No cambia el juego. `rust/cocora-map` arma ahora el trazado y el suelo de la Zona Sur del Gran Malecón, iguales bit a bit a los de `maleconSouthLayout.js` y `generateMaleconMap(seed, 'malecon_sur')` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2b-1»). La Zona Sur se partió en dos: siguen sus colisionadores y piezas móviles (1d-2b-2).

- Las constantes exportadas de `maleconSouthLayout.js` se hornean en `malecon.bin` con `node tools/rust/hornearMalecon.mjs`.
- Trazado: franjas del malecón, orilla real, caños y su bifurcación, rotonda de la Aleta, Calle 72 y mando del puente levadizo.
- Zonas: bodegas, patios, vías, plazas, arena, parqueadero y reubicación del botín y los vehículos.
- Suelo: alto del terreno, superficie, agua, orilla, corriente, rejillas, lugares, botín y vehículos.
- Son iguales los 7.250 casos del trazado y las zonas, y en cinco semillas las 16 secciones sin colisionadores y las 4.101 consultas del suelo.
- Rust arma el suelo del Sur en 16 ms; Node arma el sector entero, con sus colisionadores, en 310 ms.
- `southContext` se compara ahora sin sus funciones también en Central y Norte, donde es `null` (sus vectores no cambian).

Archivos: `rust/cocora-map/src/malecon/sur/` (nuevo), cambios pequeños en `malecon/{corredor,datos,mod,sector}.rs`, `datos/malecon.bin` generado, `tools/rust/{huellaMalecon,vectoresMalecon,geometriaSur}.mjs` y `rust/cocora-map/tests/malecon_sur_paridad.rs`. Pruebas: `cargo test --manifest-path rust/Cargo.toml`.

## 40. Migración del servidor a Rust: fase 1d-2b-2

No cambia el juego. `rust/cocora-map` arma ahora la Zona Sur entera del Gran Malecón, igual bit a bit a `generateMaleconMap(seed, 'malecon_sur')` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2b-2»). Con esto los tres sectores tienen puerto; sigue el mapa unido (1d-2c).

- Colisionadores del paseo, los puentes, el levadizo, la Aleta, la zona industrial, la plaza y el lado ciudad, en el mismo orden que JS.
- Piezas móviles del parque (carros chocones, sillas voladoras y barco) y tablero levantado del levadizo.
- El reloj de atracciones apaga la baranda del tablero con el puente arriba, como `updateSouthClock`.
- En cinco semillas son iguales las 43 secciones, las 3.291 consultas (con 42 pasos del levadizo) y el hash del mapa, con 20.811 colisionadores.
- `malecon_sector_huella` del WASM acepta `malecon_sur`.
- Rust arma el Sur en 29 ms; Node, en 337 ms.

Archivos: `rust/cocora-map/src/malecon/sur/{paseo,industria,ciudad,parque,colisiones}.rs` (nuevos), cambios en `malecon/{mod,moviles,muro,sector}.rs` y `sur/{mod,suelo,trazado,zonas}.rs`, `rust/cocora-wasm/src/lib.rs`, `tools/rust/{huellaMalecon,vectoresMalecon,piezasSur}.mjs`, `rust/cocora-map/tests/malecon_sur_piezas.rs`, `malecon_paridad.rs` y `test/cocoraWasm.test.js`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 41. Migración del servidor a Rust: fase 1d-2c-1

No cambia el juego. `rust/cocora-map` tiene los datos del mapa unido del Gran Malecón y sus piezas sueltas, iguales bit a bit a las de `maleconUnified.js` y `skatepark.js` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2c-1»). El mapa unido se partió en dos: sigue el ensamblado y el hash de `generateMap(seed, 'malecon_rio')` (1d-2c-2).

- Datos horneados: constantes del mapa unido, rejilla del skatepark y fases largas de la tormenta (55 piezas en `malecon.bin`).
- Tramos, límites, zona de tormenta y límite del mapa.
- Bosquecitos y mallas de las urbanizaciones del Norte y del Central, y choques de los extremos.
- Piso del skatepark y bodegas del Norte con su botín (la zona industrial del Sur acepta otra lista de bodegas).

Archivos: `rust/cocora-map/src/malecon/unido/` (nuevo), cambios en `malecon/mod.rs` y `sur/{industria,zonas}.rs`, `tools/rust/{huellaMalecon,vectoresMalecon,geometriaUnido}.mjs`, `rust/cocora-map/tests/malecon_unido_piezas.rs` (nuevo) y `malecon_paridad.rs`. Pruebas: `cargo test --manifest-path rust/Cargo.toml`.

## 42. Migración del servidor a Rust: fase 1d-2c-2

No cambia el juego. `rust/cocora-map` arma ahora el Gran Malecón entero, igual bit a bit a `generateMap(seed, 'malecon_rio')` en cinco semillas, contando sus consultas (la geometría del Malecón no depende de la semilla: entre semillas solo cambia el botín) ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2c-2»). Con esto se cierra la fase 1d: todos los mapas tienen puerto. En Rust se arma en 92 ms; en Node, en 721 ms.

- Los tres sectores colocados en sus tramos: el índice de cada sector sigue siendo el suyo y el del mapa unido guarda una copia, que se mantiene igual con cada tick del reloj.
- Lo que solo tiene el mapa unido: franjas y mallas del lado ciudad, bodegas del Norte, límites, choques, piezas mudadas, skatepark y monte del Sur.
- Árboles, destructibles, atracciones, hitos, botín, vehículos, suelo, rejillas y consultas, también como WASM (`malecon_sector_huella(seed, 'malecon_rio')`).

Archivos: `rust/cocora-map/src/malecon/unido/{colocar,mapa,piezas,monte,suelo,listas,secciones}.rs` (nuevos), cambios en `malecon/{moviles,sector,datos}.rs`, `espacial.rs`, `huella.rs` y `unido/{mod,borde}.rs`, `rust/cocora-wasm/src/lib.rs`, `tools/rust/{huellaMalecon,vectoresMalecon}.mjs`, `rust/cocora-map/tests/malecon_unido_paridad.rs` (nuevo) y `test/cocoraWasm.test.js`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 43. Migración del servidor a Rust: fase 1e-1

No cambia el juego. Crate nuevo `rust/cocora-sim`: `paso_jugador` mueve a un jugador a pie igual bit a bit que `stepPlayer` de `shared/physics/playerController.js`, en 10.000 pasos por mapa en el Valle, el Malecón, el Pueblo atómico y el Carguero ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1e-1»). Por cada 10.000 pasos tarda 20 ms en Rust frente a 45 ms en Node en el Valle, y 26 ms frente a 134 ms en el Malecón. Los vehículos y la Luna del Río quedan para la 1e-2.

- Suelo, aire, salto, agacharse, cuerpo a tierra, plancha, deslizarse, nadar y salir trepando del río, saltar obstáculos y contenedores, cobertura, caída libre y paracaídas, abatido, arma emplazada, curación y escudo.
- Las consultas al mapa (`collision.js`, `vault.js`, `cover.js`) pasan por un trait que implementan los cuatro mapas, sin Rapier.
- Un recorrido con semilla (`tools/rust/recorridoSim.mjs` y su copia `recorrido.rs`) prueba el paso; también como WASM (`sim_huella`).

Archivos: `rust/cocora-sim/` (nuevo), cambios menores en `rust/cocora-map/src/escenarios/{mod,pueblo,carguero}.rs` y `malecon/unido/{suelo,secciones}.rs`, `rust/cocora-wasm/`, `tools/rust/{hornearSim,huellaSim,vectoresSim,recorridoSim}.mjs` (nuevos), `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 44. Gesto de las manos al saltar, también después de salir del río

Tras salir trepando del río del Malecón una vez, en primera persona ya no se veía el gesto de las manos al saltar barandas, rejas o capós. `stepPlayer` crea `climbedOutOfWater`, `diveStarted` y `diveLanded` a medio camino y `resetStepEvents` no los borra, así que el cliente, que reutiliza su objeto de eventos, los veía en true para siempre. Ahora el controlador los pone en false antes de cada paso (`clearStickyStepEvents`). `shared/` no cambia, porque el puerto de Rust copia ese reinicio bit a bit.

Archivos: `client/js/player/controller.js` y `test/eventosPegados.test.js` (nueva). Prueba: `eventosPegados`.

## 45. Migración del servidor a Rust: fase 1e-2

No cambia el juego. `rust/cocora-sim` completa `stepPlayer`: vehículos (con el helicóptero), saltar por encima del capó de un carro y el pasajero de la Luna del Río dan lo mismo bit a bit que `shared/` en los cuatro mapas jugables ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1e-2»). Por cada 10.000 pasos de conducción tarda 22 ms en Rust frente a 41 ms en Node en el Valle, y 99 ms frente a 198 ms en el Malecón.

- `stepVehicle` y `stepHelicopter` (`vehicleController.js`, `helicopterController.js`, `bodyPush.js`), con los 18 tipos de `VEHICLE_TYPES` horneados.
- En `stepPlayer`: el conductor mueve el vehículo y cada ocupante queda en su asiento; `findVaultableVehicle`; y `stepFerrisRider` dentro de la cabina, sin cobertura.
- Un recorrido con semilla (`tools/rust/recorridoVehiculos.mjs` y su copia `recorrido_vehiculos.rs`) prueba los dos; también como WASM (`sim_vehiculos_huella`).
- Los eventos del jugador en Rust ganaron `vehicle`, así que cambiaron las huellas del recorrido a pie de la 1e-1.

Archivos: `rust/cocora-sim/src/{vehiculo,helicoptero,carroceria,rueda,recorrido_vehiculos}.rs` (nuevos), `jugador.rs`, `salto.rs`, `estado.rs`, `mapa.rs` y `recorrido.rs`; `rust/cocora-map/src/malecon/unido/mapa.rs` (`giro_corredor_rueda`), `rust/cocora-wasm/`, `tools/rust/recorridoVehiculos.mjs` (nueva) y `{hornearSim,huellaSim,vectoresSim}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 46. Migración del servidor a Rust: fase 1f-1

Sin parámetro en la URL el jugador predice como antes, en JS. Con `?simwasm` predice y re-simula su movimiento con el núcleo de Rust compilado a WASM; con `?simwasm=sombra` predice en JS y compara cada paso con el WASM. Pide `npm run wasm`; sin él, sale un aviso en la consola y sigue en JS ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1f-1»). Medido en calidad baja: los mismos FPS (topados por la pantalla), no más correcciones que en JS en el Valle y el Malecón (contadas antes de acotar `syncMap`; después no se contaron) y 0 diferencias en sombra en el Valle y el Malecón. Las medidas del Valle y parte de la sombra son de antes de acotar `syncMap` al radio del jugador y no se repitieron.

Lo que sí cambia para todos: Chrome y Node daban otros bits en `Math.exp`, `tan`, `atan`, `asin` y otras, así que la predicción del navegador se apartaba del servidor. `shared/` usa ahora `dexp`, `dtan`, `dasin` y `dacos` de `detMath.js`, y ESLint prohíbe esas `Math.*` en `shared/`.

- Puente y simulador en Rust (`cocora-sim/src/puente.rs` y `cliente.rs`, envuelto en `cocora-wasm/src/cliente.rs`).
- `client/js/net/wasmSim.js`: el paso del WASM con la firma de `stepPlayer`; copia al WASM solo los colisionadores que cambian cerca del jugador y, si algo no se puede representar o el WASM falla, da el paso en JS. También copia los tramos caídos de los puentes del Valle (`br.broken`, que quita el tablero): sin eso el WASM seguía pisando el puente entero.
- `resimulateFromServer` gana la opción `paso`. Con `?debug`, `__cocoro.simWasm()` muestra las cuentas y las correcciones.

Archivos: `client/js/net/{wasmSim.js (nuevo),prediction.js}`, `client/js/player/controller.js`, `client/js/main.js`, `shared/detMath.js`, los módulos de `shared/` que usaban esas `Math.*` (`math.js`, `grenade.js`, `ballistics.js`, `javelinLock.js`, `sights.js`, `vehicleWeapons.js`, `map/maleconSouthLayout.js` y `physics/`), `eslint.config.js`, `rust/{cocora-math,cocora-map,cocora-sim,cocora-wasm}`, `tools/rust/{vectoresMath,recorridoSim,recorridoVehiculos}.mjs`, `test/{wasmSim (nueva),detMath,cocoraWasm,eventosPegados}.test.js` y `.github/workflows/rust.yml`. Pruebas: `wasmSim`, `cocoraWasm`, `detMath` y `cargo test --manifest-path rust/Cargo.toml`.

## 47. Migración del servidor a Rust: cierre del código de la fase 1

Sin parámetro en la URL el juego es el de siempre. Con `?protowasm` las tablas binarias del `world_tick` se leen con Rust (`?protowasm=sombra` lee con los dos y compara); no da FPS y queda apagado. Con `?simwasm` o `?protowasm`, al acabar o salir de una partida el navegador manda un resumen (línea `MEDIDA` en `logs/`). `npm run repetir:rust` repite una partida grabada en el WASM y, con `--nativo`, también en Rust nativo. `npm run informes` lee las líneas `MEDIDA` y dice si pasan Predicción, Correcciones y FPS. La fase 1 sigue abierta hasta la sesión en la LAN ([docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md)); criterios en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Cierre de la fase 1».

- El jugador puede echarse cuerpo a tierra desde el principio: el controlador del cliente no iniciaba `proneLockTimer`.
- Crate `cocora-proto`, sin dependencias.
- ESLint prohíbe también `asinh`, `acosh` y `atanh` en `shared/`.
- En `shared/` solo cambia `snapshotCodec.js` (opción `unpack`); en `server/`, `clientErrors.js` (clase `medida`).

Archivos: `rust/cocora-proto/` (nuevo), `rust/cocora-sim/src/{bitacora.rs,bin/}` (nuevos), `rust/cocora-wasm/`, `tools/replay/{replayWithRust,readReports,simLog,mapHash,stepSpy,stepSpyLoader}.mjs` (nuevos) y `replayMatch.mjs`, `tools/rust/{hornearProto,huellaProto,vectoresProto}.mjs` (nuevos), `client/js/net/{wasmProto,wasmReport}.js` (nuevos), `network.js`, `pingMeter.js`, `prediction.js` y `wasmSim.js`, `client/js/{main.js,core/errorLog.js,player/controller.js}`, `shared/snapshotCodec.js`, `server/clientErrors.js`, `package.json`, `eslint.config.js` y `.github/workflows/rust.yml`. Pruebas: `replayRust`, `readReports`, `wasmProto`, `wasmReport`, `wasmSim`, `cocoraWasm`, `clientErrors`, `simTiempoReal` y `cargo test --manifest-path rust/Cargo.toml`.

## 48. Bots que se quedaban quietos en el Malecón

Muchos bots se quedaban quietos, daban vueltas en un sitio o terminaban en el río, con la malla de navegación lista o sin ella (los primeros ~34 s). Eran varias causas distintas, todas en la IA (`shared/` no cambia):

- **Aterrizaje:** ya no caen en el agua, en un puente sobre ella ni en un recinto cerrado del que no se sale andando o cuesta salir (el pabellón de cristal). Lo decide `isEnclosed`, que explora con la física del bot.
- **Botín:** en todos los mapas, no van por un arma pesada si ya llevan otra de su grupo («un arma por grupo»), y desisten de lo que no alcanzan en vez de rondarlo (3 s sin acercarse, 8 s con malla; `botLoot.js`). Al desistir se alejan un rato. Lo mismo al ir a pie hacia un carro.
- **Borde de un puente:** el que queda por fuera de la baranda vuelve al tablero (`bridgeRimExit`).
- **Al volante:** si el carro no sale de 8 m en 6 s, se bajan; en el Malecón frenan antes del río y de los caños.

Medido con partidas simuladas de 40 s con 6 bots. Sin malla falla 1 de 350 (un bot que va y viene por la orilla de un caño); antes, 28 de 40. Con malla, 0 de 42; antes, 33 de 42.

Archivos: `server/room/{botLoot.js (nuevo),bots.js,botTactics.js}` y `test/botsMalecon.test.js`, que ahora dice la semilla cuando falla. Prueba: `botsMalecon`.

## 49. Sitios del Malecón de los que no se podía salir

Quien caía en paracaídas dentro del pabellón de cristal (Norte) o de la cancha de fútbol de la plaza del Malecón quedaba encerrado: ninguno de los dos modelos tiene puerta, el techo del pabellón se atraviesa y la reja de la cancha es muy alta para treparla. Pasaba también en otros tres sitios.

- **Pabellón:** puerta de 2 m en el vidrio del lado del río, bajo el letrero, con su marco. El muro de atrás, que se ve macizo, ya no es hueco por dentro.
- **Piso del pabellón:** la losa se dibujaba 26 cm más alta que el suelo y los pies se hundían en ella. Ahora se pisa a la altura a la que se ve (`PAVILION_SLAB`) y se sube como un escalón al entrar. Es parte del pabellón: si lo derriban, se va con él. El botín que cae adentro queda encima.
- **Cancha:** portón de 3,4 m en la reja del lado de la avenida, entre dos postes del modelo.
- **Esquina con el restaurante vecino:** la caja de choque de `destructible_restaurant_01` se metía en el pabellón y atrapaba a quien cayera ahí. Se recorta por el borde de su plataforma (`DESTRUCTIBLE_MIN_CX` en `maleconMap.js`) y queda un callejón de 2 m por el que se pasa.
- **Cabaña del bosque:** la puerta se veía de 1,2 m, pero los postes de las paredes (que no giran con ellas) se metían en el hueco y solo dejaban medio metro. Ahora paran antes del marco (`CABIN_POST` en `maleconSouthLayout.js`) y se pasa por todo el ancho que se ve. Su techo se sigue atravesando.
- **Planta química:** se ve cerrada y con techo, pero chocaban solo las paredes. Ahora va maciza (`solidRectStrips`): quien cae encima queda en el techo y se baja andando.

Las medidas de la puerta, de la losa y del portón están en `shared/map/maleconOpenings.js`; el cliente recorta con ellos la malla del GLB al cargar el sector. El cambio está también en Rust, con sus datos y vectores regenerados: las grabaciones del Malecón hechas antes ya no se repiten igual, porque el mapa es otro.

Archivos: `shared/map/{maleconOpenings.js (nuevo),ferrisRide.js,maleconMap.js,maleconSouthLayout.js,maleconExtraColliders.data.js}`, `client/js/world/{maleconOpenings.js (nuevo),maleconLoader.js}`, `tools/maleconExtraColliders.mjs`, `rust/cocora-map/` (`malecon/{sector,atracciones}.rs`, `malecon/sur/{ciudad,industria}.rs`, `datos/` y vectores), vectores de `rust/cocora-sim/` y `test/maleconEntradas.test.js` (nuevo). Prueba: `maleconEntradas`.

## 50. Unión con `main`: armas nuevas con la sala repetible y Rust al día

Trae a la rama la balística, las armas nuevas y Carrera de armas de `main` (hasta `7fb9b04`), sin cambiar sus reglas.

- **Sala repetible:** el código nuevo usa el reloj y el azar de la sala (`this.now()`, `this.random()`), así que una partida grabada se repite igual. `roomClock` y `roomRandom` lo vigilan.
- **Mensajes:** `SET_GUN_GAME_CONFIG` y `TEST_FIELD_CMD` van en `server/roomInputs.js`, como los demás. `validation` falla si un mensaje de `C2S` no llega a la sala.
- **Matemáticas:** `fireModes.js`, `spread.js` y `flatMap.js` usan `detMath.js`.
- **Rust:** sin vehículos militares ni Black Hawk, con las casas más anchas y sin las columnas de torreta. El campo de pruebas no se porta: con `?simwasm`, allí predice JavaScript.
- **Grabaciones anteriores:** ya no se repiten igual, porque cambiaron las armas y el daño.
- **Numeración:** las secciones 19 a 36 de esta rama pasaron a ser 32 a 49, porque `main` ya usaba esos números.

## 51. Migración del servidor a Rust: fase 2a

No cambia el juego. Las grabaciones guardan más estado y dos pruebas dicen que Socket.IO y Recast funcionan en Rust. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2a».

- **Grabaciones, versión 2:** el resumen de cada tick incluye munición, puertas, vidrios, contenedores, balas, proyectiles, zonas y marcador. Las de antes no se aceptan: la sesión en la LAN se graba con este código. `npm run repetir -- <archivo> --traza <tick>` escribe el estado completo de un tick.
- **Socket.IO en Rust:** el cliente de hoy se conecta sin cambios a `rust/cocora-server`, que por ahora es solo la prueba.
- **Recast en Rust:** malla, rutas y multitud de bots iguales bit a bit en los cuatro mapas (`rust/cocora-recast-paridad`). Trae copiado el C++ de Recast (852 KB, licencia zlib).
- **Sin comprobar:** los dos crates en Linux, hasta que corra el CI.

Archivos: `server/recording/{matchRecorder,stateDigest}.js`, `tools/replay/{replayMatch,replayWithRust}.mjs`, `tools/rust/{escenaRecast,pruebaSocket}.mjs` (nuevos), `rust/cocora-server/` y `rust/cocora-recast-paridad/` (nuevos), `rust/Cargo.{toml,lock}`, `.gitignore` y `.github/workflows/rust.yml`. Pruebas: `stateDigest` y `rustSocket` (nuevas), `replayMatch`, `replayRust` y `cargo test --manifest-path rust/Cargo.toml`.

## 52. Migración del servidor a Rust: fase 2b

No cambia el juego. Las reglas de combate, el inventario y los modos de `shared/` ya tienen puerto en Rust, igual bit a bit al de Node, para la sala que viene en la 2c. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2b».

- **`rust/cocora-rules`:** armas, disparo, balas, impactos, chaleco, escudo, granadas, cohetes, explosivos colocados, inventario, cajas, recarga, Equipos, Resurgimiento y revivir.
- **`rust/cocora-rayos`:** los rayos contra el mapa en Pueblo atómico y Carguero, con puertas, vidrios y contenedores.
- **Para quien cambie una regla en `shared/`:** ahora hay que cambiarla también en Rust, o falla el CI (fila «Reglas de combate en Rust» de `CLAUDE.md`).

Archivos: `rust/cocora-rules/` y `rust/cocora-rayos/` (nuevos), `rust/cocora-sim/src/cobertura.rs`, `tools/rust/{hornearReglas,vectoresReglas}.mjs` (nuevos), `rust/Cargo.{toml,lock}`, `.gitignore` y `.github/workflows/rust.yml`. Prueba: `cargo test --manifest-path rust/Cargo.toml`.

## 53. Migración del servidor a Rust: fase 2c

El juego sigue en Node y no cambia para quien juega. Una sala en Rust juega Resurgimiento sin bots ni red y repite grabaciones de Node con el mismo estado y los mismos avisos en cada tick, en Pueblo atómico y Carguero. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2c».

- **`rust/cocora-sala`:** la sala y el binario `repetir`, que compara una grabación y dice el primer tick distinto.
- **Servidor de Node:** `server/` usa el seno, el coseno, `atan2` y `asin` de `shared/detMath.js`. Cambia el último bit de algunos números; en el juego no se nota.
- **Grabaciones, versión 3:** también cuentan las peticiones de azar. Las de antes no se aceptan.
- **Para quien cambie `server/room/`, `server/gameRoom.js` o `server/roomInputs.js`:** si toca algo del Resurgimiento a pie, hay que cambiarlo también en Rust, o falla el CI (fila «Sala en Rust» de `CLAUDE.md`).
- **Dos errores encontrados en Node, sin corregir:** `containers_destroyed` revela a todos lo que traen los regalos cerrados de la pila, y pedir una recarga justo cuando termina la anterior la empieza de nuevo.
- **Vector `nivelar.txt` del Valle al día:** seguía con las casas de antes de ensancharlas. Rust da lo mismo que Node con el nuevo.
- **Sin comprobar:** Linux, hasta que corra el CI.

Archivos: `rust/cocora-sala/` (nuevo), `rust/cocora-map/src/escenarios/`, `rust/cocora-sim/`, `server/gameRoom.js`, `server/room/*.js`, `server/nav/*.js`, `server/recording/*.js`, `tools/replay/*.mjs`, `eslint.config.js`, `test/helpers/{scriptedMatch,resurgenceScripts,salaRust}.mjs` y `.github/workflows/rust.yml`. Pruebas: `salaRust` y `salaRustPartidas` (nuevas), `stateDigest`, `replayMatch` y `replayRust`.

## 54. Migración del servidor a Rust: fase 2d

El juego sigue en Node y no cambia para quien juega. La sala de Rust ya juega con bots a pie: repite partidas de Resurgimiento con relleno, en Pueblo atómico y Carguero, con el mismo estado y los mismos avisos en cada tick. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2d».

- **`rust/cocora-bots`:** la malla, las rutas y la multitud de los bots. El C++ de Recast se mudó aquí desde `cocora-recast-paridad`.
- **`rust/cocora-sala`:** lo que decide cada bot (andar, buscar botín, ver, disparar, cubrirse, curarse y esquivar explosivos).
- **Servidor de Node:** solo cambia `--traza`, que ahora muestra la memoria de cada bot. Las grabaciones siguen en la versión 3.
- **Para quien cambie los bots o `server/nav/`:** si toca algo que corre en Resurgimiento, hay que cambiarlo también en Rust, o falla el CI (filas «Sala en Rust» y «Navegación de los bots en Rust» de `CLAUDE.md`).
- **Sin comprobar:** Linux, hasta que corra el CI.

Archivos: `rust/cocora-bots/` (nuevo), `rust/cocora-sala/src/bots*.rs`, `rust/cocora-recast-paridad/`, `tools/rust/vectoresNav.mjs`, `server/recording/stateDigest.js`, `test/helpers/{botScripts,resurgenceScripts}.mjs` y `.github/workflows/rust.yml`. Pruebas: `salaRustBots` y `salaRustBotsPartidas` (nuevas), `stateDigest` y `replayMatch`.

## 55. Migración del servidor a Rust: fase 2e

El juego sigue en Node y no cambia para quien juega. Ahora hay un segundo servidor, en Rust, que abre el juego en el navegador y juega Resurgimiento con bots en Pueblo atómico y Carguero, con el cliente de hoy. Es de prueba: escucha en el puerto 3001 y solo en este equipo. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2e».

- **`rust/cocora-server`:** conexiones, reconexión, límites y limpieza de mensajes, archivos del juego y el hilo que corre la partida.
- **`rust/cocora-sala` y `rust/cocora-proto`:** arman el `world_tick`, `self_state`, `lobby_state` y `game_started`, y graban.
- **Cuesta menos que Node** con cuatro clientes y cuatro bots: 0,3–0,4 ms por tick contra 1,2–1,4 ms.
- **Grabaciones, versión 4:** cada tick dice si mandó instantánea. Las de antes no se aceptan. Es lo único que cambia en `server/`.
- **Prueba e2e:** `E2E_MODO=resurgimiento` la juega en ese modo y `E2E_SERVIDOR=rust`, contra Rust.
- **Para quien cambie la red (`server/connections.js`, `validation.js`, `staticFiles.js`, el ritmo de los ticks o el códec):** hay que cambiarlo también en Rust, o falla el CI (fila «Red en Rust» de `CLAUDE.md`).
- **Encontrado en Node, sin corregir:** `player_interact_attraction` y `set_time_of_day` no tienen límite de frecuencia.
- **Sin comprobar:** Linux, hasta que corra el CI, y personas de verdad.

Archivos: `rust/cocora-server/`, `rust/cocora-sala/src/{codificador,instantanea,grabacion,vestibulo}.rs`, `rust/cocora-proto/src/escribir.rs`, `server/recording/`, `tools/replay/replayMatch.mjs`, `tools/rust/{vectoresLimpieza,vectoresProto,medirServidor,pruebaSocket}.mjs`, `test/helpers/{servidorRust,jugadorAutomatico}.mjs`, `test/e2e/lanMultiplayer.spec.js`, `eslint.config.js` y `.github/workflows/rust.yml`. Pruebas: `rustServidor`, `rustServidorHttp` y `rustServidorPartidas` (nuevas), `rustSocket`, `salaRust*` y `replayMatch`.

## 56. Migración del servidor a Rust: fase 2f (código)

El servidor de Rust queda listo para jugar Resurgimiento con personas en la red local. `npm start` sigue siendo Node. Falta la sesión, que cierra las fases 1 y 2: [docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md). Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2f».

- **Registro en `logs/`:** el servidor de Rust escribe en el mismo archivo que Node y con el mismo formato, y `npm run informes` lee los dos.
- **Direcciones de la red** en la consola, con los adaptadores de verdad primero, y al cerrar una línea `[ticks]` con el más largo.
- **Sala llena:** con 24 personas, 1,4 ms por tick en el Pueblo y 1,8 en el Carguero (Node, 2,7 y 3,4), y con la mitad de la gente en una red mala los demás no pierden ticks.
- **Una hora seguida:** 12 partidas con gente que entra, sale y se cae; la memoria creció 2,2 MB y la grabación se repite igual en Node y en Rust.
- **Herramientas nuevas:** `tools/rust/cargaServidor.mjs` (una hora de partidas seguidas) y `tools/rust/redMala.mjs` (retardo y pausas), y opciones nuevas en `medirServidor.mjs`.
- **`npm run informes`** muestra también el ping y un resumen por mapa.
- **La guía de la sesión** usa los dos servidores: partidas 1 y 2 en Node, y 3, 4 y 5 en Rust.
- **No se tocó** `client/`, `server/` ni `shared/`.

Archivos: `rust/cocora-server/src/{registro,red_local,web,main,opciones,limpieza,conexiones,ritmo}.rs`, `rust/cocora-sala/src/grabacion.rs`, `tools/rust/{cargaServidor,redMala,medirServidor,pruebaSocket}.mjs`, `tools/replay/readReports.mjs` y `.github/workflows/rust.yml`. Pruebas: `rustServidorRegistro` (nueva) y `readReports`.

## 57. Migración del servidor a Rust: fase 3a

El juego sigue en Node y no cambia para quien juega. El servidor de prueba en Rust ya juega también Battle Royale, en Pueblo atómico y Carguero, igual que Node en cada tick. Detalle y reparto de la fase 3 en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3a».

- **`rust/cocora-sala`:** la zona que se cierra, las bajas con su caja, quien mira, el final, los drones y los bots sin bandos.
- **`rust/cocora-server`:** acepta Battle Royale en los dos escenarios y rechaza lo demás con un aviso en el chat.
- **Grabaciones versión 5:** guardan también vehículos, fauna, drones, avión, paquetes, casas y puentes. Las anteriores ya no se pueden repetir.
- **Más liviano:** con 24 personas y 8 bots en el Carguero, 1,2 ms por tick y 25 MB (Node, 2,3 ms y 413 MB).
- **`medirServidor.mjs --modo royale`** mide ese modo.
- **Para quien cambie la zona, los drones o el Battle Royale en `server/room/`:** hay que cambiarlo también en Rust, o falla el CI (fila «Sala en Rust» de `CLAUDE.md`).
- **De `server/` solo cambió la grabación.** No se tocó `client/` ni `shared/`.

Archivos: `rust/cocora-sala/src/{royale,tormenta,drones}.rs` y `rust/cocora-rules/src/dron.rs` (nuevos), el resto de `rust/cocora-sala/src/`, `rust/cocora-server/src/{conexiones,main}.rs`, `server/recording/`, `tools/rust/{hornearProto,hornearReglas,vectoresReglas,medirServidor}.mjs`, `test/helpers/{royaleScripts,resurgenceScripts,jugadorAutomatico,salaRust}.mjs` y `.github/workflows/rust.yml`. Pruebas: `salaRustRoyale` y `salaRustRoyalePartidas` (nuevas), `rustServidor`, `rustServidorPartidas` y `stateDigest`.

## 58. Migración del servidor a Rust: fase 3b

El juego sigue en Node y no cambia para quien juega. La sala de Rust ya juega un Battle Royale completo en el Valle del Cocora, entre personas y a pie, igual que Node en cada tick. El servidor de prueba en Rust todavía no ofrece ese mapa: lo hará al terminar la 3d, con vehículos y bots. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3b».

- **`rust/cocora-sala`:** avión y paracaídas, botín y regalos del árbol, río, casas y puentes que se rompen, animales, paquetes aéreos y vehículos sin conductor.
- **`rust/cocora-rayos`:** las mallas de choque de las 9 edificaciones del Valle, horneadas con `tools/rust/hornearMallas.mjs`.
- **Para quien cambie el Valle en `server/room/`, o el `.glb` de un puente o un evento:** hay que llevarlo también a Rust, o falla el CI (filas «Sala en Rust» y «Estructuras del Valle» de `CLAUDE.md`).
- **Error encontrado en Node, sin corregir:** si el juego de alguien se congela en el aire, la zona no empieza para nadie (ver Pendientes).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-sala/src/{avion,casas,puentes,fauna,paquetes,vehiculos}.rs`, `rust/cocora-rayos/src/mallas.rs` con `datos/edificaciones.bin`, `rust/cocora-rules/src/fauna.rs`, `tools/rust/hornearMallas.mjs` y `test/helpers/valleScripts.mjs`. Pruebas: `salaRustValle` y `salaRustVallePartidas`, y en Rust `valle_paridad` y `derrumbe_paridad`.

## 59. Migración del servidor a Rust: fase 3c

El juego sigue en Node y no cambia para quien juega. En la sala de Rust las personas ya usan los vehículos del Valle del Cocora (Hummer, moto, bicicleta y helicóptero), igual que Node en cada tick. El servidor de prueba en Rust todavía no ofrece ese mapa: faltan los bots (3d). Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3c».

- **`rust/cocora-sala`:** subir, bajar y cambiar de puesto; conducir, chocar y atropellar; disparar desde el asiento; la protección de la carrocería, y saltar del helicóptero en el aire.
- **`rust/cocora-sim`:** los ángulos de tiro de cada puesto y por dónde se baja la gente.
- **Para quien cambie `server/room/vehicles.js` o los asientos de `shared/vehicles.js`:** hay que llevarlo también a Rust, o falla el CI (filas «Sala en Rust» y «Movimiento en Rust» de `CLAUDE.md`).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-sala/src/ocupantes.rs`, `rust/cocora-sim/src/asientos.rs` y `test/helpers/vehiculoScripts.mjs`. Prueba: `salaRustVehiculos`; `azarValle` ahora también conduce.

## 60. Migración del servidor a Rust: fase 3d

El juego sigue en Node y no cambia para quien juega. El servidor de prueba en Rust ya ofrece el Battle Royale del Valle del Cocora, con vehículos y bots que saltan del avión, pelean, cruzan el río y conducen igual que en Node en cada tick. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3d».

- **`rust/cocora-bots`:** la malla del Valle.
- **`rust/cocora-sala`:** los bots en el avión, en el río y al volante.
- **`rust/cocora-server`:** acepta el Valle, y arma el mapa en otro hilo para que empezar la partida no congele el juego. Con 24 clientes automáticos, el tick dura la mitad que en Node.
- **Para quien cambie los bots en `server/room/` o la malla en `server/nav/`:** hay que llevarlo también a Rust, o falla el CI (filas «Sala en Rust» y «Navegación de los bots en Rust» de `CLAUDE.md`).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-sala/src/{bots_aire,bots_conducir}.rs` y `test/helpers/botValleScripts.mjs`. Pruebas: `salaRustBotsValle`, `salaRustBotsVallePartidas` y `salaRustBotsValleAzar` (nuevas), `rustServidor` y `rustServidorPartidas`.

## 61. Migración del servidor a Rust: fase 3e

El juego sigue en Node y no cambia para quien juega. El servidor de prueba en Rust ya ofrece el Battle Royale del Gran Malecón, con vehículos, bots, río y atracciones, igual que en Node en cada tick. Con esto juega Battle Royale en los cuatro mapas. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3e».

- **`rust/cocora-sala`:** árboles, quioscos y pabellón que se rompen, la fruta, la Luna del Río, el carrusel y el puente levadizo; el rescate de quien se ahoga, y los bots que esquivan el agua y salen de ella.
- **`rust/cocora-bots`:** la malla del Malecón.
- **Corregido en Rust:** la altura de un vehículo, un puente roto o una casa rota podía llegar 1 mm o 1 cm distinta de la de Node, según el redondeo. Venía de las fases 3b y 3c.
- **Errores encontrados en Node, sin corregir:** cuatro del Malecón (ver Pendientes).
- **Para quien cambie el Malecón o los bots en `server/room/`:** hay que llevarlo también a Rust, o falla el CI (fila «Sala en Rust» de `CLAUDE.md`).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-sala/src/{malecon,atracciones,bots_agua}.rs`, `rust/cocora-map/src/malecon/unido/partida.rs`, `test/helpers/maleconScripts.mjs` y `botMaleconScripts.mjs`. Pruebas: `salaRustMalecon`, `salaRustBotsMalecon` y `salaRustMaleconPartidas`.

## 62. Migración del servidor a Rust: fase 3f

El juego sigue en Node y no cambia para quien juega. El servidor de prueba en Rust ya ofrece Equipos, Carrera de armas y Práctica, iguales a los de Node en cada tick. Con esto juega todos los modos en sus mapas, menos el campo de pruebas, que se queda solo en Node: quien lo pida en Rust recibe el aviso en el chat. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3f».

- **Equipos:** bases, rondas, zona, abatidos que se arrastran y se reviven, y los bots que levantan a los suyos.
- **Carrera de armas:** los niveles, la baja final con el machete y la clasificación.
- **Práctica:** los muñecos, la munición sin fin y la consola (`carro`, `ir`).
- **Errores encontrados en Node, sin corregir:** dos, uno de Equipos en el Malecón y otro de la consola de Práctica (ver Pendientes).
- **`tools/rust/medirServidor.mjs`** mide también estos modos (`--modo equipos`, `carrera` o `practica`).
- **Para quien cambie uno de estos modos en `server/room/`:** hay que llevarlo también a Rust, o falla el CI (fila «Sala en Rust» de `CLAUDE.md`).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-sala/src/{bases,rondas,abatidos,bots_equipo,carrera,practica}.rs`, `tools/rust/vectoresEquipos.mjs` y, en `test/helpers/`, `teamScripts.mjs`, `teamBotScripts.mjs`, `gunGameScripts.mjs`, `practiceScripts.mjs` y `modosScripts.mjs`. Pruebas: `salaRustEquipos`, `salaRustEquiposMapas`, `salaRustEquiposBots`, `salaRustCarrera`, `salaRustPractica`, `salaRustModosPartidas` y `salaRustModosAzar`.

## 63. Migración del servidor a Rust: fase 3g (código)

El juego sigue en Node y no cambia para quien juega. El servidor de prueba en Rust ya tiene lo que le faltaba por fuera de la partida, y aguantó 30 personas con bots y una red con pérdidas. Falta la sesión con personas, que cierra las fases 1, 2 y 3: [docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md). Detalle y medidas en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3g».

- **Panel `/admin`** con `ADMIN_PASSWORD`, igual al de Node: quién está conectado, las direcciones, la configuración y el registro en vivo.
- **La segunda visita es corta:** los módulos llevan su versión en la dirección y el navegador los guarda un año, como en Node.
- **Teléfonos y otros equipos** reciben los archivos comprimidos, y con `?perf` sus FPS salen en la consola del servidor.
- **`TRUST_PROXY=1`** para cuando haya un proxy o túnel delante.
- **Herramientas:** `medirServidor.mjs` mide con paquetes perdidos (`--perdida 3`) y hasta 30 personas; `cargaServidor.mjs` da vueltas por los cinco modos y los cuatro mapas.
- **La guía de la sesión** tiene cuatro partidas más, para la fase 3.
- **Dependencias nuevas** de `cocora-server`: `brotli`, `regex`, `tokio-util`, `ureq`, `memory-stats` y `flate2` (que ya usaban otras crates).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-server/src/{pagina,comprimidos,admin,consola,informe}.rs`. Pruebas: `rustServidorAdmin` y `redMala` (nuevas), `rustServidorHttp` y `rustServidorRegistro`.

## 64. Migración del servidor a Rust: fase 4 (código)

El estado del mundo y los pasos del jugador pueden ir por UDP, para que un paquete perdido en el Wi-Fi no detenga el juego. Viene apagado y el juego sigue en Node, sin cambios para quien juega. Falta la sesión con personas, que cierra las fases 1 a 4: [docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md). Detalle y medidas en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 4».

- **`COCORA_CANAL=1`** en el servidor de Rust ofrece el canal, en el mismo número de puerto que la web. Si el UDP está cerrado, o con `?sincanal` en la dirección, se juega por WebSocket como siempre.
- **Es un canal de datos de WebRTC,** no WebTransport: el navegador no da WebTransport en páginas `http://`.
- **Los eventos y los fotogramas clave siguen por el WebSocket.** Si el canal tropieza tres veces en 30 segundos, el servidor lo deja y esa conexión sigue por WebSocket.
- **El informe `MEDIDA`** se manda antes de cortar la conexión al cerrar la página: si no, decía `ws` aunque se hubiera jugado por UDP.
- **El ping** se mide por el camino que se esté usando. El informe `MEDIDA` trae `transporte` y `cambiosTransporte`, y `npm run informes` separa cada mapa por camino.
- **Herramientas:** `medirCanal.mjs` compara los dos caminos con pérdidas; `redMalaUdp.mjs` es la red que pierde datagramas.
- **La guía de la sesión** tiene dos partidas más, para la fase 4.
- **Dependencia nueva** de `cocora-server`: `str0m`.
- **`server/` no cambió.**

Archivos nuevos: `rust/cocora-server/src/{canal,paquete,entregas}.rs`, `client/js/net/{channelPackets,rtcChannel,worldChannel}.js` y `tools/rust/{medirCanal,redMalaUdp,vectoresCanal}.mjs`. Pruebas nuevas: `rustCanal`, `channelPackets`, `worldChannel` y `redMalaUdp`.

## 65. Migración del servidor a Rust: fase 5a

El servidor de Rust ya hace todo lo que hace el de Node, y el programa de escritorio para alojar partidas lo usa por dentro. `npm start` sigue en Node: cambiarlo espera la sesión con personas ([docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md)). Detalle y medidas en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 5a».

- **Campo de pruebas en Rust,** igual al de Node en cada tick, con toda su consola.
- **`npm run start:rust`** compila si hace falta y arranca (hoy es `npm start`: sección 66).
- **El `.env`** se lee igual en los dos servidores.
- **Programa de escritorio (`npm run servidor`):** mismo panel, con el servidor de Rust. El registro de errores y las grabaciones quedan en la carpeta de datos del programa. Al cerrarlo a mitad de partida, la grabación queda completa.
- La primera vez que se abra a la red, Windows preguntará por `cocora-server`. (Ya no se empaqueta: sección 68.)
- **CI:** las pruebas del servidor de Rust corren también en Windows.
- **`server/`, `client/` y `shared/` no cambiaron.**

Archivos nuevos: `rust/cocora-map/src/plano.rs`, `rust/cocora-sala/src/campo.rs`, `rust/cocora-server/src/{entorno,estado}.rs`, `desktop/server/serverProcess.js`, `tools/rust/{arrancar,vectoresEntorno,vectoresPlano}.mjs` y `test/helpers/campoScripts.mjs`. Pruebas nuevas: `salaRustCampo`, `rustServidorEntorno`, `serverProcess` y `arrancarRust`.

## 66. Migración del servidor a Rust: fase 5b

**`npm start` ya es el servidor de Rust,** en el puerto 3000 y abierto a la red, como el de Node. Pide [Rust](https://rustup.rs) instalado. El cambio se hizo sin haber jugado antes la sesión con personas que pedía el plan. Qué falta por probar con gente: [docs/CORTE_RUST.md](docs/CORTE_RUST.md).

- **`npm run dev`** compila y reinicia el servidor cuando cambia el código de `rust/`.
- **`npm run start:rust` ya no existe:** es `npm start`.
- **`cocora-server` sin `HOST` se abre a la red** (antes, solo este equipo). Las pruebas y las herramientas piden `127.0.0.1`.
- **El canal UDP sigue apagado** hasta comparar las partidas 11 y 12 de la guía; se prende con `COCORA_CANAL=1`.
- **`server/`, `client/` y `shared/` no cambiaron.**

- **Pruebas del canal UDP:** a veces fallaban porque Windows reserva cientos de puertos UDP seguidos y el servidor de la prueba arrancaba sin canal. Ahora buscan un puerto que sirva en TCP y en UDP. Al jugar no pasaba: el puerto es fijo.

Archivos nuevos: `docs/CORTE_RUST.md`, `tools/rust/vigilar.mjs` y las pruebas `vigilarFuentes` y `puertoCanal`.

## 67. Migración del servidor a Rust: fase 5c, sin el servidor de Node

**`server/` ya no está.** El único servidor es el de Rust. El último commit con el de Node es `dcc2217`. Se borró antes de la sesión con personas, por decisión de quien dirige el proyecto: lo que se ha jugado en Rust es con jugadores automáticos y uno o dos navegadores.

- **Ya no existen** `npm run start:node`, `dev:node`, `repetir:node` ni `repetir:rust`, ni las herramientas `aim_check.mjs` y `tick_bench.mjs`.
- **Una regla nueva de la partida** se escribe en `rust/cocora-sala`, con su prueba en `src/pruebas/`. Lo que el cliente también calcula (movimiento, mapas, armas) va en `shared/` y en Rust.
- **Pruebas:** se fueron 68 archivos enteros y 64 perdieron la parte que corría Node.
- **Paquetes de npm que salen:** `bufferutil` y `@recast-navigation/*`. `express` queda solo para una herramienta de capturas. Después de actualizar, corran `npm install`.
- **Corregido, se nota al jugar:** con «fuego amigo» activo, un vehículo ya no atropella a los compañeros del conductor; los aparta, como en Node.
- **Las reglas se comprueban sin Node:** 80 partidas suyas quedaron guardadas en `rust/cocora-sala/tests/data/partidas/`, y `cargo test -p cocora-sala` las repite tick a tick. También se guardaron las respuestas del panel de administración y del registro de errores (`test/fixtures/`).
- **Qué reemplazó a cada prueba que usaba `server/`:** [docs/EQUIVALENCIA_PRUEBAS.md](docs/EQUIVALENCIA_PRUEBAS.md).
- **`npm run repetir`** repite una grabación en Rust, también si quedó cortada.
- **`cocora-server --semilla <n>`** repite el azar de la sala.
- **Las herramientas de capturas y rendimiento** abren el servidor de Rust.
- **Movidos:** las páginas del panel, de `server/admin/` a `panel/`; `lanAddresses.js`, a `desktop/common/`.

Detalle: [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 5c».

## 68. Limpieza y orden del repositorio

No cambia nada en el juego.

- **Modelos por código:** los 7 `.js` que estaban sueltos en `Modelos 3D/` están en `client/js/models/`, y la fuente del letrero, en `client/assets/fonts/`. El servidor ya no sirve `Modelos 3D/`, que queda solo para las fuentes.
- **23 modelos `.glb` que nadie cargaba** salen de `client/assets/models/` (48 MB). `main` borró 35 en `b2ba16e`; de esos, 13 siguen aquí porque el catálogo de edificaciones de esta rama todavía los carga.
- **Prototipos ya portados** que salen de `Modelos 3D/`: `Animación v1`, `Animación v2` y `Armas v1`. `Aviones v1` se queda: tiene aeronaves sin portar.
- **Documentos:** las revisiones van en `docs/auditorias/` y lo de los personajes, en `docs/personajes/`. Se borraron 5 bitácoras de trabajos terminados.
- **Electron empaqueta solo el cliente:** salen `electron-builder.servidor.json`, `dist:servidor` y `dist:portable:servidor`, y `dist:win` ya no pide Rust. El servidor se corre con `npm start`; su panel de escritorio sigue con `npm run servidor`, desde el código.

Todo lo borrado está en git hasta el commit `c04844a`.

## 69. Las pruebas automáticas ya no encierran el mouse

Las pruebas abren el juego en un Chrome invisible que capturaba el mouse de verdad: el cursor del equipo quedaba en un recuadro de 1270×710 hasta que terminaban. Ahora, si el navegador es automatizado, la captura se simula (`client/js/core/simulatedPointerLock.js`, prueba `pointerLockSimulado`). Para los jugadores no cambia nada.

## 70. Unión con `main` (`1f82b98`): sus reglas nuevas, en el servidor de Rust

`main` escribió estas reglas para el servidor de Node, que aquí ya no existe. Donde sus secciones de este archivo nombran `server/…`, la regla está en el módulo del mismo tema de `rust/`.

- **En la sala** (`rust/cocora-sala`): cuerpo a cuerpo (cadena de tres golpes, puños, lanzar el arma, empujón del remate), vida y cargador solo de cerca, fauna que ve y oye, Halcón con mira fija, ráfaga y torreta, y drones en todos los mapas.
- **En la red** (`rust/cocora-server`): cuentas en SQLite con código de recuperación (`cuentas.rs`, `con_cuenta.rs`; crate nueva `rusqlite`, con SQLite compilado adentro), los mensajes nuevos con su límite, y el aviso de código viejo (`vigia.rs`). La base es la misma de Node: `datos/cuentas.db` se abre tal cual.
- **En `shared/` con puerto:** puentes más anchos, base de las casas, escalones al aterrizar, zonas de impacto según la dirección al caminar y las columnas nuevas del `world_tick`.
- **Cómo se comprobó:** las 80 partidas congeladas y 42 nuevas se jugaron con las reglas de `main` en Node y en Rust, y dieron el mismo estado y los mismos avisos en cada tick. Eso destapó un error del puerto, ya corregido: la fauna seguía reaccionando con la partida terminada.
- **Partidas congeladas:** se rehicieron las 80 y hay 5 más de cuerpo a cuerpo (85). Las grabaciones son **versión 6**: las anteriores ya no se pueden repetir.
- **Distinto de `main`, a propósito:** si mata una danta, el aviso la nombra; allá decía «La Tormenta».
- **Igual que en `main`, por si no era la idea:** un golpe a puños o con machete suena como un disparo para la fauna.
- **Arreglado de `main`:** la ventana de Novedades se le abría a quien entraba por primera vez (la entrada automática guarda el apodo antes de que lleguen las novedades), y `datos/` en `.gitignore` también escondía `rust/*/datos`: ahora es `/datos/`.
- **e2e:** guarda sus cuentas en una carpeta temporal, no en `datos/`, y comprueba el botón «Cuenta» y el código de recuperación.

## 71. Se borra la ventana de escritorio del servidor

- **Sale `npm run servidor`** con lo suyo: `desktop/server/`, `desktop/common/serverSettings.js`, su icono y la prueba `desktopServer`. El servidor se corre con `npm start`, se configura en `.env` y se mira en `/admin` (pide `ADMIN_PASSWORD`).
- **Movidos:** `serverProcess.js` a `tools/lib/serverProcess.mjs` (lo usa `npm start`), `lanAddresses.js` a `test/helpers/direccionesLan.mjs` (solo lo usa una prueba) y `PROGRESO_AUDITORIA_ARMAS.md` a `docs/auditorias/`.
- **Quien usó esa ventana** tiene sus cuentas, grabaciones y registros en `%APPDATA%\Cocora Strike Servidor\`: no se tocaron. Para seguir con esas cuentas, `DATA_DIR` a esa carpeta.

## Mensajes de red nuevos (`shared/protocol.js`)

- **Cliente → servidor:** `MAP_LOADING`, `MAP_READY`, `PLAYER_INTERACT_ATTRACTION`, `PICK_FRUIT`, `SET_TIME_OF_DAY`, `DEV_SPAWN_VEHICLE`, `DEV_TELEPORT`.
- **Servidor → cliente:** `MALECON_PROP_DESTROYED`, `MALECON_TREE_HIT`, `MALECON_TREE_FELLED`, `ATTRACTION_STATE`, `CONTAINERS_DESTROYED`, `FRUIT_STATE`, `TIME_OF_DAY_CHANGED`, `BULLET_IMPACT`.
- **Canal UDP:** `CHANNEL_READY`, `CHANNEL_OFFER` y `CHANNEL_ANSWER`.
- **Otros:** botón `COVER` y modos `vault_climb`, `vault_hood` y `vault_window` (`shared/config.js`).
- **Cambiados (22 de diciembre de 2026):** `DRONE_INPUT` del Halcón lleva la mira en el suelo (`ax`, `az`) y si está fijada (`lock`); `DRONE_FIRE` lleva el arma y, en la ráfaga, `salvo`, `dx`, `dz` (`rust/cocora-server/src/limpieza.rs`). Desde el 23, `DRONE_INPUT` lleva además `trigger` (torreta), `SHOT_FIRED` puede traer `droneId` y `BULLET_IMPACT`, `fromDrone`.

Servidor y clientes deben tener la misma versión.

## Pendientes

- Cuentas: quien no generó su código de recuperación antes de borrar los datos del navegador no tiene cómo volver a su cuenta. Dos navegadores en la misma cuenta no se sincronizan en vivo: el equipamiento que cambia uno, el otro lo pisa al entrar con el suyo; las estadísticas sí son las del servidor.
- Cuentas: la cuenta vacía que tenía un navegador antes de recuperar otra queda en la base sin uso.
- Cuentas: cada servidor tiene su base. Quien juega en dos servidores ve en el menú las estadísticas del último al que entró.
- Cuentas: el nivel que se ve en la sala lo sigue mandando el cliente (`SET_LOADOUT`); el servidor podría calcularlo de la cuenta.

Por decidir:

- Autor y permiso de uso del barco (`Mapas/Barco carguero _v1/`): el archivo no lo dice.
- Permiso de uso de los modelos de `Modelos 3D/Contenedores/`: los archivos no lo dicen. Confirmarlo antes de subirlos a GitHub y completar `client/assets/models/CREDITOS.md`.
- Cerca de 2 m del sector Norte que separa la boca del caño y su puente del resto del sector.

Por hacer:

- Sesión en la LAN ([docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md)) para cerrar las fases 1 a 4 de la migración a Rust (secciones 46, 47, 56, 63 y 64, y con ella empieza a llenarse [docs/CORTE_RUST.md](docs/CORTE_RUST.md); las grabaciones ya son versión 6). Antes de ella solo se probó con clientes automáticos: faltan personas de verdad, una sola partida de 15 minutos y el navegador con 7 personas.
- La zona no empieza si el juego de alguien se congela en el aire y deja de mandar mensajes: espera a que todos aterricen (`rust/cocora-sala/src/tormenta.rs`).
- Con `?simwasm`, un paso de cada subida a un vehículo lo da JavaScript: la copia del vehículo que usa la re-simulación (`_vehSnapRow` en `client/js/net/prediction.js`) empieza vacía, sin `wheelSpin`, y ese giro queda en NaN. No se nota en el juego.
- Un carro que pega contra el borde de la orilla del río del Malecón sale lanzado hasta 17 m hacia arriba (física del vehículo en `shared/`, con puerto en Rust).
- En el Malecón, a quien rescatan del río nunca le llega el aviso «Rescatado del Río Magdalena»: el servidor de Node lo mandaba por un campo que nadie asignaba, y `rust/cocora-sala/src/agua.rs` copia ese comportamiento.
- En el Malecón, quien no salta del avión cuando va hacia el norte cae a unos 2 m por fuera del muro del límite y no puede volver a entrar: `completePlaneExit` al final de la ruta no usa `limitPosition`.
- Quien se ahoga en la zona Central del Malecón puede reaparecer hasta a unos 300 m (`getSafePromenadeRespawn`).
- Al destruir la Luna del Río, los choques de sus cabinas quedan: se puede seguir de pie en el aire donde había una.
- En Equipos en el Malecón nunca salen los regalos extra de la zona (en el Valle, unos 19 por ronda): `spawnZoneLoot` compara la altura con el agua del Valle (`WATER_LEVEL`) y no con `map.waterLevel`. Está en `rust/cocora-sala/src/botin.rs`.
- En una segunda Práctica en la misma sala, los carros de la consola desaparecen antes de llegar al tope de 10: la lista de carros de `rust/cocora-sala/src/practica.rs` no se vacía entre partidas.
- Con `TRUST_PROXY=1`, el servidor cree en la primera dirección de `X-Forwarded-For`. Si el proxy la agrega al final en vez de reemplazar la cabecera, quien se conecta puede inventar la suya y saltarse `ADMIN_ALLOWED_IPS` y el bloqueo por intentos.
- Dos rarezas al leer el `.env`, copiadas de Node: si el archivo empieza con BOM (Bloc de notas, «UTF-8 con BOM»), la primera línea no cuenta; y una variable con solo espacios (`X=   `) toma como valor la línea siguiente. Se evitan empezando el archivo con un comentario y dejando `X=` sin espacios.
- Los demás edificios del modelo (restaurantes, comercios y bodegas del Norte y el Central) chocan con cuadrados sin girar: se choca con el aire en sus esquinas y en las terrazas. El recorte de la sección 49 solo quita el lado que tocaba el pabellón.
- Huecos en la piel: ya no queda ningún personaje que deje ver el fondo (sección «Personajes sin huecos en la piel»). Falta mirarlo jugando. Queda por decidir la tela de dentro que se ve en los de dos caras: en la falda de maga y el vestido de la novia sale como manchas oscuras. Para un cuerpo nuevo: probar primero `node tools/close_skin_seams.mjs <id>` y mirar `skinStretch`; si estira demasiado, añadirlo a `OPEN_SEAMS` y correr `node tools/ajustes_skins_p2.mjs <id>`.
- Confirmar en una partida con lanzacohetes que la pantalla ya no se congela (sección 17): está corregido y con prueba, falta jugarlo.
- Empalmar las ciclorrutas del Sur y del Norte (unos 8 m de diferencia).
- Mejorar el modelo de la cabina de la Luna del Río (medidas en `docs/ATRACCIONES_MALECON.md`, sección 2.5).
- Grabar la cobertura en la repetición de la muerte. (El botón táctil para cubrirse ya no aplica: ninguna tecla pide cubrirse, ver `core/input.js`.)
- Probar en un teléfono el botón Fijar del Halcón y la vista cenital, que en el móvil no tiene botón (en el teclado es Mayús).
- El misil del Halcón vuela en curva y desde algunos ángulos de la órbita roza la copa de un árbol que el láser no toca (medido en un punto del Cocora: 3 de 180 ángulos, estalla a 13 m del blanco).
- Conectar dos animaciones que aún no se usan: patada a la puerta (en el Carguero ya se abren corriendo, sin la animación) y asomarse en pared alta.

Por probar en el juego a FPS normales:

- Las animaciones de la sección 19 con varios jugadores: trepar un contenedor, cubrirse contra una pared real y abrir puertas corriendo.
- Saltos, cobertura y asomarse, con otro jugador mirando.
- Dos jugadores en una cabina de la Luna del Río; la rueda en el celular.
- El Carrusel Veneciano.
- Una partida completa en el Carguero y en el Pueblo, y los abatidos de Equipos en el Malecón.
- El Halcón MQ-X con la mira fija en el suelo (sección 32): sensación del ratón, el fijado, la ráfaga con el clic y la vista cenital, y sus misiles en el Pueblo y el Carguero.
- La torreta .50 del Halcón (sección 32): daño y dispersión en una partida con gente, sonido a 10 balas por segundo y el clic sostenido con ratón de verdad y en el celular.
- Los regalos con drones en el Gran Malecón y en una partida de Resurgimiento (sección 32): con prueba en el Pueblo y el Carguero, sin jugar.

## 72. Filtro de cine: una paleta por mapa

- **Qué se ve:** cada mapa tiene su color, con menos saturación, pasto oliva en vez de verde vivo, grano leve y viñeta. Solo en calidad media y alta con WebGL, como el resto del posproceso.
- **Ajustes:** «Color de la imagen» (Cine, Suave o Sin retoque) reemplaza la casilla anterior. Quien la tenía apagada queda en Sin retoque.
- **Cómo:** `client/js/core/cineLook.js` calcula una tabla 3D por mapa, de día y de noche. La GPU la lee una vez por píxel en `postFx.js`, o en `upscaler.js` si el gobernador apaga el posproceso. No toca el servidor ni las colisiones.
- **Visibilidad:** `test/cineLook.test.js` exige que las sombras no se oscurezcan más de un 15 % y que el rojo del contorno enemigo conserve su color.
- **Costo** (RTX 3050, 1280×720, Carguero, calidad alta): 10,28 ms por fotograma contra 10,29 ms del color de antes. Falta medir en un portátil sin tarjeta dedicada.
- **Capturas:** `node tools/capture_look.mjs capturas/cine`, el antes a la izquierda y el filtro a la derecha.

## 73. Materiales realistas en el Valle del Cocora

- **Qué se ve:** roca con grietas y musgo en peñascos y muros, orilla mojada, bordes de pasto irregulares, luz suave en pasto y flores, y montañas con monte y neblina. Solo en el Cocora, en calidad media y alta.
- **Cómo:** `client/js/world/realMaterials.js` guarda un interruptor (`REAL`) que leen los materiales del mapa: cambia en vivo, sin recompilar. Usa las texturas del terreno que ya estaban en memoria; no se descarga nada nuevo. No toca el servidor ni las colisiones. `?sinmateriales` lo apaga.
- **Pasto oscuro:** la mitad de las matas recibía la luz al revés por su cara de atrás. El arreglo solo está en el Cocora; en los demás mapas sigue igual.
- **Nubes de bolas:** al empezar cada partida, en todos los mapas, `testEnvironment.reset()` encendía las nubes viejas encima de las del cielo. Corregido, y ahora la orden `nubes` del campo de pruebas apaga las que se ven.
- **Costo** (RTX 3050, 1920×1080, Práctica): entre 0,4 y 0,9 ms más por fotograma en alta, y entre 0,1 y 0,4 ms en media. Falta medir en un portátil sin tarjeta dedicada.
- **Capturas:** `node tools/capture_look.mjs capturas/materiales --mapas cocora --suelo --looks cine-,cine`, el antes a la izquierda.
- **Pendiente:** los costales y la plaza de las ruinas siguen con aspecto de caricatura; y los demás mapas. El agua y los árboles, en la sección 74.

## 74. Agua y árboles realistas en el Valle del Cocora

- **Qué se ve:** río con color según la profundidad real, ondas con la corriente, reflejo del cielo y espuma en hilos; copas con hojas pequeñas en capas, corteza con vetas y matas cubiertas de hojas. Solo en el Cocora, en calidad media y alta, con el mismo interruptor `REAL` de la sección 73.
- **Cómo:** `client/js/world/realWater.js` (río y espuma de las rocas) y `client/js/world/realLeaves.js` (copas, matas, palmas y guadua). Son solo shaders: no cambian la geometría, las colisiones ni el servidor, y no se descarga nada nuevo. La malla del río lleva un atributo nuevo, `aRiver`, con la profundidad y los rápidos.
- **Costo** (RTX 3050, 1920×1080, sumado al de la sección 73): entre 0,2 y 1,3 ms más por fotograma en alta y entre 0,3 y 1,0 ms en media. Falta medir en un portátil sin tarjeta dedicada.
- **Capturas:** `node tools/capture_look.mjs capturas/naturaleza --mapas cocora --suelo --looks cine-,cine`. Las vistas 7 a 11 son de árboles, guadua, mata y vado.
- **Pendiente:** las hojas de la guadua, las palmas y los helechos conservan sus láminas grandes; solo cambió su color.

## 75. Materiales realistas en el Gran Malecón

El Malecón usa el mismo interruptor `REAL` del Cocora: calidad media y alta, y `?sinmateriales` lo apaga. No descarga nada nuevo ni cambia mallas, colisiones o el servidor.

- **`client/js/world/realMalecon.js`** clasifica los materiales del mapa ya armado y les pone su parche: césped, asfalto (grietas y desgaste; conserva la pintura), pisos, muros (chorreaduras), setos, hojas, flores, árboles lejanos y la otra orilla. El horizonte pintado cambia los círculos verdes por copas.
- **`client/js/world/maleconLawn.js`** dibuja el mapa una vez desde arriba para saber dónde hay césped a la vista, y `groundCover.js` siembra ahí pasto bajo, a 38 m del jugador. Guarda una rejilla de unos 16 MB de memoria.
- **Costo** (RTX 3050, 1920×1080, Práctica, cuatro puntos): alta, de −0,3 a +2,3 ms por cuadro (lo peor, el bosque: 23,4 → 25,7); media, de +0,1 a +1,5 (20,3 → 21,8). En baja queda apagado. La medida varía cerca de 1 ms. Sin medir en un portátil con gráficos integrados.
- Pruebas: `realMalecon`, `realMaterials`, `groundCover`. Capturas: `node tools/capture_look.mjs <carpeta> --mapas malecon_rio --suelo --looks cine-,cine`.
- **Pendiente:** contenedores, Luna del Río, carrusel y vehículos conservan su aspecto; la silueta de los árboles lejanos sigue siendo de pocas caras. El Pueblo atómico y el Carguero están en la sección 76.

## 76. Materiales realistas en el Pueblo atómico y el Carguero

Con esto, los cuatro mapas usan el interruptor `REAL`: calidad media y alta, y `?sinmateriales` lo apaga. No descarga nada nuevo ni cambia mallas, colisiones o el servidor.

- **`client/js/world/realScenarios.js`** tiene un parche por clase de material, que funciona en Standard, Lambert y Toon.
  - Pueblo: arena, patios secos con calvas, calle remendada, aceras, tablas descascaradas, tejas, madera gris, pintura con polvo y rocas en capas. Las lomas de afuera (`horizonLandscape.js`) tienen cárcavas y arena que trepa. En los patios crece pasto con volumen (`puebloLawnField`), no en caminos ni casas.
  - Carguero: casco y mamparos de plancha soldada en vez de ladrillos, cubierta con óxido y charcos, torre y grúas con chorreaduras. El marco negro de los contenedores toma el color de su marca; el óxido va en las medidas del contenedor y cae con él.
- **`realWater.js`** suma el mar abierto y la estela (`injectRealSea`, `injectRealWake`), que usa `seaPlane.js`.
- **Costo** (RTX 3050, 1920×1080, Práctica, cuatro puntos por mapa): alta, de +0,3 a +1,6 ms por cuadro (lo peor, el Pueblo desde arriba: 16,7 → 18,3); media, de +0,2 a +1,2. En baja queda apagado. Sin medir en un portátil con gráficos integrados.
- Pruebas: `realScenarios`, `realMaterials`. Capturas: `node tools/capture_look.mjs <carpeta> --mapas pueblo_atomico,carguero --suelo --looks cine-,cine`.
- **Pendiente:** los contenedores HD de prueba (`?contenedores=hd`) conservan su aspecto.

## 77. Pared de la tormenta más tenue de lejos

La pared morada de la zona tenía la misma opacidad en todas partes y teñía el paisaje entero. Ahora se ve entera hasta 25 m de la cámara y baja hasta el 28 % desde los 90 m (`STORM_WALL` en `client/js/world/sky.js`). Vale en todos los mapas y calidades. No cambian la zona, el daño ni el tinte de quien está dentro de la tormenta. Prueba: `paredTormenta`.

## Qué incluir en el commit

- **Sí:** `client/`, `rust/`, `panel/`, `desktop/`, `shared/`, `test/`, `tools/`, `CAMBIOS.md`, `CLAUDE.md` y los `.md` de `docs/`. El juego necesita los `.glb` nuevos de `client/assets/` (el mapa pesa unos 21 MB).
- **No:** `Modelos 3D/` y `assets/` de la raíz (fuentes de los modelos), `.agent/`, `.claude/`, las capturas de `docs/` (unos 13 MB) y `dist/`, que ya está ignorada.

Agrega las carpetas por nombre. Con `git add .` entraría también lo de la lista "No".

## Cómo actualizar este archivo

- Al terminar un cambio, corrige la sección que le toca o agrega una. Escribe qué cambia para el jugador y en qué archivos.
- Quita de Pendientes lo que quede resuelto.
- Después de un commit, cambia el commit de referencia de arriba y deja solo lo que siga sin llegar a `main`.

## Choques invisibles del Gran Malecón (23 de diciembre de 2026)

Corregidos los cuatro de la auditoría. Hay que reiniciar el servidor para que valgan.

- Avión estrellado del extremo norte: el choque sigue su huella dibujada (`PLANE_FOOTPRINT` en `maleconUnified.js`, medida sobre `ac130_transport.glb`; si se cambia el tamaño o giro del avión hay que volver a medirla).
- Montañas rusas: dibujo y choque salen de las mismas columnas (`southCoasterSupports`).
- Puente levadizo: los choques de los estribos van donde los muros dibujados, girados con el puente (`maleconMap.js`).
- Árbol del borde (cx 838): el dibujo usa el mismo margen que las colisiones, así que ya se ve.
- Restaurantes, locales, bodegas, quioscos y esculturas del caimán: chocaban con dos cuadrados sin girar que sobresalían hasta 9 m y cerraban el paso. Ahora usan su huella medida (`DESTRUCTIBLE_FOOTPRINTS` en `maleconMap.js`), con pared en el contorno y techo pisable.
- `botsMalecon` («40 s de paseo») falla a ratos con bots quietos, también sin este cambio (2 de 6 corridas sin las huellas, 3 de 6 con ellas).
- **Esquinas del mapa (24 de diciembre):** el cuadrado del mundo (±700) recortaba las dos esquinas del lado ciudad y se frenaba sin ver nada. `UNIFIED_WORLD_HALF` pasó a 880 y las paredes de los extremos empiezan en cz −560 (con el mundo más grande se podían rodear por el río). El minimapa se ve un 20 % más pequeño y su rejilla de alturas, que también usa Rapier, pasa de 4,4 a 5,5 m por celda.

# Notas de la rama de Node

Cambios que se hicieron con el servidor de Node y ya están portados. Las rutas `server/…` que nombran son de ese servidor; hoy viven en `rust/`.

## Castillo San Felipe: murallas a la sombra, relieve y grano fino (30 de diciembre de 2026)

Solo cliente y modelo. El castillo se veía con «secciones negras»: no eran huecos del modelo (en el visor suelto no salen), eran dos cosas del sombreado dentro del juego.

- **Murallas a la sombra casi negras.** El material estándar solo recibía ahí la luz del cielo, poca y azulada. `client/js/world/castilloSurface.js` (nuevo) multiplica la luz indirecta de los materiales `castillo_…`, más en el rojo que en el azul (`CASTLE_AMBIENT`). Es un factor sobre la luz que haya, así que de noche no brilla.
- **Raya negra bajo los pretiles.** Era la cara de abajo del cordón, que solo recibe la luz del suelo. El cordón sale ahora 7 cm en vez de 18, con un chaflán empinado por debajo.
- **Relieve con paralaje** (parallax occlusion mapping) en murallas, pisos y calle: las juntas entre sillares se ven hundidas según desde dónde se mira. Entre 5 y 12 muestras por píxel, y se apaga entre 8 y 22 m. La altura va en el canal rojo de la textura de rugosidad (`tools/colombia/glb.mjs`), que el juego no usaba.
- **Mapa de detalle:** un grano de 256 px hecho por código que se suma de cerca (hasta 20 m) al color y a la normal de piedra, piso, calle y madera.
- Lo aplica `scenarioPieces.js` a los materiales del castillo por su nombre. En calidades bajas o con materiales baratos solo sube la luz. `?castillo=simple` lo apaga para comparar.
- **Rendimiento, sin cifra firme.** Medido con `tools/perf/mapa_fps.mjs` sin tope de fotogramas, encendido y apagado uno tras otro: entre igual y un 20 % más lento en las vistas con mucha muralla. El equipo estaba cargado ese día (el castillo sin retoques daba 55 a 90 FPS, contra 120 a 160 dos días antes) y las medidas bailaban de una corrida a otra. Falta repetirlo con el equipo libre.
- Prueba nueva: `castilloSuperficie` (cada retoque encuentra su sitio en el sombreador real de three). Fotos de carga y miniatura rehechas.

No lo vi jugando: revisado con fotos tomadas en el juego. De noche no lo probé.

## Regalos que no se podían abrir (28 de diciembre de 2026)

En algunas partidas un regalo quedaba dentro del casco del helicóptero estrellado, entre la cola y una roca o bajo el piso de una casa: se veía pero no se podía abrir o recoger.

- `server/room/loot.js`: al crear cada regalo y al soltar sus objetos se comprueba que alguien de pie alrededor pueda alcanzarlos (`canReachSpot`); si no, van al sitio libre más cercano (`reachableSpot`). Prueba: `regalosAlcance`, que fallaba en algunas semillas.
- De paso: `network.js` ya no falla sin `window.location`, y las pruebas `contenedores` y `socketTransport` se pusieron al día con el segundo salto y las salas.
- **Queda por decidir:** el segundo salto permite pasar por encima de paredes y rejas que antes cerraban el paso.

## Varias salas en un servidor (27 de diciembre de 2026)

Pedido del usuario: poder decidir si entra a otra sala, o entrar a una que esté en espera.

- **Cada sala es una partida entera aparte** (`server/rooms.js`): su `GameRoom`, sus conexiones (`attachConnections`) y su espacio de Socket.IO. La sala 1 es la de siempre, en el espacio por defecto: quien entra sin elegir cae ahí y nada cambia. Las demás van en `/s2`, `/s3`… y se abren cuando alguien las pide, hasta 4 (`MAX_ROOMS`, tope 12). Una sala abierta se queda abierta: vacía y en espera, su tick dura centésimas de milisegundo.
- **Servidor** (`server/index.js`): `GET /api/rooms` (fase, personas, bots y mapa de cada sala; sin nombres), `POST /api/rooms` (abre una y devuelve su número; 409 si ya no caben), `/api/next-seed?sala=N` y `/health` con `humans` sumado entre salas y `rooms`. La malla de navegación de los bots y el registro de tirones se comparten. `attachConnections` y `createRoomIo` aceptan el servidor o el espacio de una sala.
- **Cliente.** La sala va en la dirección, `?sala=N` (`client/js/net/roomChoice.js`); cambiar de sala recarga la página. Botón «Salas · N» en la barra del menú y ventana de salas (`client/js/ui/roomsPanel.js`): lista ordenada (primero donde ya esperan, luego las vacías, al final las que juegan), «Entrar» y «Abrir una sala nueva». Al irse, el cliente se despide a propósito para no dejar su cuerpo esperando en la sala anterior.
- **Entrar a una sala en partida.** Quien llega pasa a espectador, como antes; ahora se le abre sola la ventana de salas, encima de la partida, con el aviso de que puede quedarse o pasar a una en espera. Por eso la ventana vive fuera del menú (`.rooms-overlay`).
- **Si la sala de la dirección ya no existe** (el servidor se reinició y solo trae la 1), el cliente vuelve a la sala 1.
- **Probado.** `node --test test/salas.test.js` (dos jugadores reales en dos salas: no se ven ni reciben los mensajes del otro) y `test/eleccionSala.test.js`. En el navegador, contra un servidor en el 3190: ver la lista, pasar de la sala 1 a la 2 (la 1 queda vacía al instante), iniciar una partida en la 2 y entrar con otra pestaña (se abre la ventana con el aviso).
- **Lo que no hace.** Las salas extra no se cierran solas ni sobreviven a un reinicio del servidor. El panel de administración y el de Electron siguen mostrando solo la sala 1. Las cuentas son las mismas en todas, pero las estadísticas del registro de consola de cada sala van por separado. No se midió el costo de dos partidas con bots a la vez en este portátil (i5 de 4 núcleos): cada partida en marcha suma su simulación al mismo proceso.
- **Hay que reiniciar el servidor** para que traiga las salas.

## El ping sube y saca de la partida: el servidor se reiniciaba solo (27 de diciembre de 2026)

Reporte del usuario: el ping se eleva mucho y lo saca de la partida.

- **Causa.** El servidor en el que juega corre con `npm run dev`, que era `node --watch server/index.js`: se reinicia al guardar cualquier archivo de `server/` o `shared/`. Con varios chats editando, `logs/errores-2026-12-27.log` muestra 16 versiones distintas del servidor entre las 10:36 y las 13:53: al menos 15 reinicios en poco más de tres horas. En cada uno el servidor deja de contestar (el ping del HUD sube), la conexión se corta y, como el servidor nuevo no conoce la ficha de reanudar, el jugador vuelve al menú. No hay ninguna regla que expulse por ping; el latido de Socket.IO espera 30 s y la reanudación, 60.
- **Arreglo** (`tools/dev_server.mjs`, ahora `npm run dev`): el cambio queda pendiente mientras `/health` diga que hay alguna persona conectada (campo nuevo `humans`, sin bots) y el servidor se reinicia cuando sale la última. Enter en la terminal lo fuerza. El modo de antes queda en `npm run dev:watch`.
- **Probado de punta a punta** en el puerto 3190: sin nadie, reinicia al cambiar un archivo; con un jugador en la sala, avisa y espera; al salir el jugador (más los 30 s de gracia de la sala), reinicia. Prueba: `node --test test/devServidor.test.js`.
- **Para que aplique** hay que cerrar el `npm run dev` que esté abierto y lanzarlo otra vez: el que corre ahora sigue con `node --watch`.
- **Lo que no arregla.** Con el servidor esperando, quien entre nuevo recibe el código de `shared/` del disco, más nuevo que el del servidor (el aviso `staleCode` de siempre). Y aparte del servidor, hoy hubo congelados de 4 a 21 s en el navegador del usuario (Intel UHD 620) mientras otros chats corrían navegadores de prueba con 29 bots en el mismo equipo: eso también se siente como un tirón, y no se tocó.
- **Choque de puertos.** Las pruebas de este chat usaron el 3100, el mismo puerto del servidor del usuario; a las 13:31 su servidor no pudo arrancar por eso. Desde ahora las pruebas van del 3190 en adelante (anotado en `CLAUDE.md`).

## Las zonas de impacto siguen a la cabeza al mirar arriba y abajo (27 de diciembre de 2026)

Tercer paso de la lista de cinemática inversa («mirar hacia donde se apunta»). **El dibujo ya lo hacía**: torso, cuello y cabeza siguen la mirada (`soldierAvatar.js`, paso 2 de la pose) y el servidor inclinaba las zonas con ella. Lo que no cuadraba eran las zonas con el dibujo.

- **Medido con la receta de `tools/hitbox_measure.mjs`** (centro de la cabeza dibujada frente al de su zona; su radio es 13 cm). De frente coincidían (3 cm). Mirando abajo la cabeza dibujada baja y la zona no bajaba: 8 cm de diferencia a 0,5 rad y 17 a 1 rad de pie; 21 agachado andando. Mirando arriba la zona se echaba atrás menos que el dibujo: 9 cm a 1 rad de pie, 15 agachado andando.
- **Arreglo** (`hitboxLook`, `hitboxWaistY` y `rayHitsBody` en `shared/hitbox.js`): mirando abajo las zonas de encima de la cintura, además de adelantarse, bajan (14 cm la cabeza a 1 rad, con el ángulo elevado a 1,5); mirando arriba se echan atrás con 0,44 m por metro y radián en vez de 0,30; y agachado la cintura desde la que se mueven es 0,75 m en vez de 1 m.
- **Después:** de pie, 4 cm o menos en toda la mirada; andando, 8 o menos; agachado andando, 8 o menos.
- **Sin tocar.** Agachado y quieto, el centro de la zona de la cabeza va 13 cm por delante del punto medio de los huesos también de frente: esa cápsula está ajustada a la piel, no a los huesos, y no se cambió; respecto a ese punto de partida ahora se mueve con la mirada a 8 cm o menos. La puntería de los bots (`bodyPoint`) sigue sin contar la mirada del blanco.
- **Cambia el combate:** un tiro a la cabeza de quien mira muy abajo o muy arriba ahora da donde se ve la cabeza. Lo usan el servidor y la distancia de puntería del cliente (el mismo código). **Hay que reiniciar el servidor.**
- Pruebas: `miraZonas` (nueva). Pasan `hitbox`, `cover`, `melee` y `bulletSim`. Sin probar en una partida.

## Mapa nuevo: Castillo San Felipe (27 de diciembre de 2026)

Escenario pequeño nuevo, `castillo_san_felipe`, elegible en la sala y en Resurgimiento y Carrera de armas como el Pueblo atómico y el Carguero.

- **Planta real.** Predio, murallas y plataformas salen de OpenStreetMap (`tools/colombia/castillo_datos.mjs` → `shared/map/scenarios/castillo.data.js`). Las alturas son aproximadas, puestas a mano.
- **Todo es terreno.** `shared/map/scenarios/castillo.js` arma una rejilla de alturas de 50 cm con las plataformas, el talud de las murallas, los pretiles y las rampas. El jugador choca con las murallas como con un barranco; no hay cajas de choque para ellas. Los objetos sí chocan: garitas, cañones, muros bajos, cajas, barriles, palmas, la casa de la cima y el monumento.
- **Rampas.** La de acceso sube en zigzag desde la calle; cinco más unen las plataformas hasta la cima y terminan en un descanso llano de 3,5 m. La plataforma pequeña del sur no tiene subida y ahí no sale nada; tampoco en los patios cerrados entre murallas (`castilloReachable`).
- **Disparos y bots.** Los rayos de Rapier y la malla de navegación usaban la rejilla de 2 m del mapa, que redondeaba murallas y no veía los pretiles: una bala los cruzaba. Ahora el castillo entrega una malla fina de unos 115.000 triángulos (`map.collisionMesh`) y hunde la rejilla de 2 m en esa zona (`map.physicsHeightGrid`). Los dos campos son nuevos y los leen `shared/physics/rapierWorld.js` y `server/nav/navGeometry.js`; un mapa que no los trae sigue igual.
- **Pasos anchos.** La malla de los bots (agente de 0,4 m en celdas de 0,4 m) no pasa por menos de unos 2,5 m. Por eso se recortaron la punta norte de la plataforma intermedia y un pico de la batería del norte, tres rampas son más angostas y los cañones no van junto a las rampas.
- **Dibujo.** `npm run castillo` (`tools/bake_castillo.mjs`) escribe el modelo con las mismas medidas. En el cliente entra por `scenarioPieces.js` como una sola pieza, con material de edificación (`cocoraAssets.js`) para conservar el color por vértice.
- **Alrededor.** Mar al nivel del agua del valle (`biome: 'ocean'`), calles y edificios de fuera del área de juego solo de decorado, sin reja en el borde y sin pasto sembrado (`map.groundCover: false`, nuevo en `groundCover.js`).
- **Vegetación del juego.** Las palmas hechas por código salieron del modelo. Ahora hay 46 palmas de selva, 26 plátanos y 34 arbustos de sigilo, los mismos modelos del valle (`unityNature.js`), en la ladera y al pie del cerro. Van en `map.props` y los siembra `buildInstancedEnvironment`, que antes se saltaba en todos los escenarios: ahora corre si el mapa trae `plantProps: true` (`world.js`). Los troncos chocan donde están en el modelo (`natureTrunk`) y los arbustos esconden como en el valle (`stealthBushGrid`).
- **Repaso del mapa (27 de diciembre).** Revisado con 20 fotos de cerca tomadas en el juego. Arreglado: merlones que quedaban medio en el aire junto al hueco de una rampa o salían por una esquina aguda (`parapetMargins`), trozos sueltos de banqueta, tapas de cajas y muros con la textura estirada (ahora se proyecta según la cara), cajas, barriles y cureñas sin textura (madera nueva), la calle lisa (concreto nuevo) y los pisos de rampa a 2 cm del piso que tapan (ahora 4,5 cm). Las murallas son algo más claras.
- **Modelo más liviano.** Texturas en WebP: el `.glb` pasó de 6,0 a 2,0 MB. Los suelos (piso, césped y calle) ya no entran en la pasada de sombras: su material termina en `_sinsombra` y `scenarioPieces.js` lo respeta. Una pieza de escenario puede traer su altura (`piece.y`) en vez de apoyarse en el terreno.
- **En trozos, pero pocos.** El modelo va en cuatro cuadrantes (`CASTILLO_CHUNK`), cada uno una pieza. Medido con la herramienta nueva `tools/perf/mapa_fps.mjs` en una Intel UHD 620, sin tope de fotogramas, en la peor vista: trozos de 80 m (32) daban 85 FPS; cuatro cuadrantes, 125; un solo trozo, 127. En esa gráfica pesan las llamadas de dibujo, no los triángulos. Con el tope normal el castillo va a 60 FPS, igual que el Pueblo atómico; los 12 FPS de antes eran del navegador de prueba. No hay medida sin tope del modelo anterior, así que no se sabe si esto lo hizo más rápido.
- Fotos de carga y miniatura hechas con `tools/capture_cargas.mjs`; el castillo no entra en la portada.
- Pruebas: `castillo` (se llega a pie a cada plataforma, aparición, puestos y botín) y las de mapas pequeños. En `mapasPequenos` la comprobación de «no se salió» ahora compara con el terreno bajo cada jugador, no con el del centro del mapa.

Bots: en partidas simuladas de 3 a 5 minutos con 8 bots ninguno se quedó quieto más de 2 s, y subieron hasta la cima. La prueba `castillo` comprueba que su malla llega de la calle a cada plataforma.

Sin probar: una partida con más gente. En el navegador de prueba el juego iba a unos 12 FPS; no medí en un equipo real.

En `Modelos 3D/Colombia/` (no va a git) quedaron además una copia del castillo y la ciudad de Barranquilla en 64 cuadros `.glb` generada desde OpenStreetMap (`tools/colombia/bajar_osm.mjs` y `ciudad_osm.mjs`), con su visor (`node tools/colombia/visor.mjs`). No están en el juego.

## Casas con la luz prendida de noche (27 de diciembre de 2026)

De noche el servidor cerraba las contraventanas de las 76 ventanas de las casas del Cocora, así que no había por dónde ver una luz. Decisión del usuario: abrir algunas.

- **Qué casas** (`litHouseIds` y `HOUSE_NIGHT_LIGHTS` en `shared/map/destructibleHouses.js`): un tercio de las casas con arbolito, elegidas por la semilla de la partida, las mismas en servidor y cliente (5 de 15 con la semilla 7).
- **Servidor** (`applyHouseOpenings` en `server/room/interactables.js`): de noche, en cada una de esas casas empiezan abiertas las contraventanas de las 2 ventanas más cercanas al bombillo (`litWindowIds`; al azar por toda la casa quedaban abiertas ventanas de cuartos a oscuras); las puertas siguen cerradas y las demás casas, cerradas del todo. **Cambia el juego:** por esas ventanas se mira y se dispara hacia adentro, y se cruzan con el salto por ventana.
- **Cliente** (`buildHouseNightLights` en `client/js/world/destructibleHouses.js`): un bombillo claro colgado a 2,15 m sobre el arbolito (siempre en un cuarto cerrado y bajo techo) y su ancla de luz, que alumbra el cuarto con las 6 luces puntuales de `lights.js`. El grupo solo se ve de noche. Si a la casa le cae un fragmento, se queda sin luz (`turnOffHouseLight`): el bombillo no puede quedar colgado del aire.
- Pruebas: `casasEncendidas` (nueva) y la primera de `puertasDiaNoche`, cambiada: de noche ya no «todo cerrado», sino solo contraventanas de casas encendidas. Pasan `fincasDestructibles`, `arbolitosCasas` y `gameRoom`.
- **Visto en una partida de noche** (práctica, Cocora, con vistas de la escena desde cámaras puestas a mano): adentro el cuarto queda alumbrado en cálido con el bombillo sobre el arbolito; desde afuera se ve la ventana encendida y la luz en el pasto a 18 m. La luz puntual quedó en 3,6 con alcance 12 m y caída 1,3: con 1,5 el cuarto se veía desde afuera igual de oscuro que la noche. No tiene sombras, así que también aclara algo el muro y el suelo de afuera. En una casa del pueblo (`finca_modular_v1`) el cuarto se ve más apagado por la ventana. El halo del bombillo no se vio: en esa carga el postproceso estaba apagado; el de las farolas sí se vio en otra.
- **Arreglo de paso: las partidas de noche empezaban con luz de día** (`syncTestFieldScene` en `client/js/main.js`, desde el 21 de diciembre). Al empezar cualquier partida se reinicia el entorno del campo de pruebas, y ese reinicio devolvía el cielo a los colores de arranque y borraba la intensidad base del sol, que volvía a 1,48. Ahora vuelve a aplicar la hora de la partida. Medido: sol 1,48 antes, 0,42 después.
- **Hay que reiniciar el servidor** para que tome el cambio.
- **Falla que ya estaba, resuelta:** la segunda prueba de `puertasDiaNoche` (salto por ventana) da 21 de 24 ventanas cruzadas en `finca_destructible_v2`. No pasa por este cambio (falla igual corrida sola). **Causa encontrada:** en el último commit la finca tenía 4 ventanas y se cruzaban todas; el modelo nuevo (`finca-bloques-v3`, sin commit) tiene 8 y un baño en la esquina de atrás al este. El muro norte del baño (`Muro_Bano_Norte_Tramo`, z = −1,10, de x = 2,70 a 5,38) llega al muro este justo en la mitad de la ventana de ese costado (z = −1,35, de −2,20 a −0,50): media ventana da a la alcoba y media al baño, y quien salta cae contra el muro. Es la misma ventana en las tres casas (local 5,38; −1,41). **Arreglado** (a pedido del usuario), en `houseBuilder.ts` de ese modelo: el muro norte del baño pasó a z = −0,25, con lo que la ventana queda entera dentro del baño, y `Muro_Bano_Oeste_S` se alargó hasta ahí (1,35 m). El baño mide ahora 2,0 × 3,0 m de muro a muro (antes 2,0 × 2,0) y entre él y el muro del medio queda un rincón de 1,1 m de ancho abierto al hall. Rehorneado con `npm run casas`: cambiaron `finca_destructible_v2.glb` y `eraCollisionProxy.data.js`; también salieron distintos `finca_destructible.glb` (no sale idéntica dos veces) y `centro_medico_pueblo.glb`, sin que se tocaran sus modelos; `casas3d.data.js` quedó igual. Huella del mapa regenerada (`mapFingerprint.golden.json`). Se cruzan las 24 ventanas de las tres fincas y pasan `puertasDiaNoche` (las dos), `mapFingerprint`, `shared`, `fincasDestructibles`, `arbolitosCasas`, `casasEncendidas`, `medirCasas`, `eraCollisionProxy`, `paracaidasCasas`, `edificiosPueblo` y `puebloSalento`. Sin ver la casa en pantalla.

## Luces que el brillo toma: farolas, faros y estrella (27 de diciembre de 2026)

El brillo del postproceso (`core/postFx.js`, calidades media y alta) solo toma lo que pasa de 0,6 de luminancia lineal, y la escena se dibuja en 8 bits: subir una emisión por encima de 1 no da más halo, solo la aclara hasta blanco.

- **Medido en la escena de noche.** En el Malecón casi todo ya pasaba (faroles, bombillos del toldo, Luna del Río: 0,88 a 0,98). En el Cocora las farolas no tenían nada que brillara: son una sola malla con textura.
- **Farolas del Cocora** (`client/js/world/lampGlow.js`): de noche, un elipsoide aditivo cálido en cada cabeza de luz, una malla instanciada para las 37. Las posiciones de las cabezas (`LAMP_HEADS`) están medidas sobre los tres modelos; si cambia un `streetlight_*.glb`, hay que volver a medirlas. Lo prende `applyTimeOfDay`.
- **Faros de los vehículos hechos por código** (`setVehicleNightLights` en `vehicleModels.js`): de noche el material `light` pasa a `#ffe9b8` × 1,3. Los carros civiles de GLB no cambian.
- **Postes del Pueblo atómico:** el bombillo pasa de `#ffe2a0` a `#fff0c4`. **Estrella del árbol de Navidad:** emisión `#ffd27a` × 1,6 (traía `#b27b20`).
- **Lo que no se puede con este brillo:** las luces rojas, verdes y azules (semáforos, puente levadizo, aleta, luces rojas y azules del árbol). Un rojo puro no pasa de 0,21 de luminancia; para que suelten halo habría que aclararlas hasta rosado, o dibujar la escena en media precisión.- Prueba: `node --test test/lampGlow.test.js`. Con ella pasan `vehicleModels`, `civilVehicles` y `puebloAtomico`, y el lint de lo tocado. Las farolas se revisaron en una vista de la escena de noche; el halo en una partida real, los faros, los postes y la estrella no se miraron en pantalla (el navegador de prueba iba a 4 FPS).

## Disparar corriendo: las balas bien apuntadas ya dan (26 de diciembre de 2026)

Reporte: corriendo, con la cruz sobre un rival cercano, los tiros no hacían daño; quieto sí.

- **Causa.** El servidor acepta el origen del disparo que manda el cliente solo si está cerca de donde él tiene al jugador; si no, usa su posición y conserva la dirección del cliente, con lo que la bala sale en paralelo y pasa a un lado. El margen era fijo, 2,1 m. Pero el cliente va por delante del servidor: la cola de pasos guarda hasta 150 ms en marcha normal (`INPUT_QUEUE_CATCHUP`), más lo que aún no llegó y los atascos de la red (`logs/tirones-*.log` muestra varios de 150 a 350 ms en movimiento). A 8,2 m/s eso son 1,2 a 3 m, y la boca del arma en tercera persona suma medio metro.
- **Reproducido** con un tiro sin dispersión al pecho de un rival a 8 m: da hasta 1,5 m de adelanto y falla desde 1,8 a 2 m, hacia cualquier lado.
- **Arreglo** (`shotOriginSlack` en `server/room/combat.js`): el margen es 2,1 m más la velocidad por el tiempo de adelanto (pasos en cola × 1/60 s + 0,12 s), con tope de 8 m. Quieto sigue en 2,1 m; esprintando con la cola normal, unos 4,3 m. Los bots no cambian. De pasajero cuenta la velocidad del vehículo. La línea de vista entre las dos posiciones se sigue exigiendo, así que no se dispara a través de una pared.
- **No se tocó la dispersión.** Un fusil de cadera esprintando abre un cono de ±0,027 rad (unos ±20 cm a 8 m, ±40 cm a 15 m) y la cruz lo muestra; eso es de diseño (`shared/spread.js`).
- Prueba: `node --test test/origenDisparo.test.js`. Con ella pasan `hitbox`, `bulletSim`, `cover`, `melee`, `dispararCorriendo` y `civilVehicles`. Sin probar en una partida real.
- **Hay que reiniciar el servidor** para que tome el cambio.

## Propuesta: Valle del Cocora a 960 × 960 m (26 de diciembre de 2026)

Solo un plan, sin código: [docs/PLAN_COCORA_960.md](docs/PLAN_COCORA_960.md). Para partidas de hasta 50 jugadores el mapa de hoy deja 8 200 m² por jugador (PUBG Haven, 31 250). El plan pide medir antes 50 participantes en el mapa actual, luego hacer que el tamaño sea del mapa y no una constante, y solo entonces agrandar el terreno y llenarlo. Pendiente de que el usuario decida si se hace.

**Fase 0 medida (mismo día).** Con 50 participantes el servidor va sobrado (tick de 4,3 ms de mediana y 18 ms como máximo, de 50) y la red son unos 33 KB/s por jugador. El cliente no llega en la Intel UHD 620: en el avión baja de 16 a 10 FPS con la CPU en 76 ms por fotograma, y en el suelo hay parones de hasta 1 s. Las tablas están en el plan. Para medirlo se agregó `MAX_BOTS` (variable de entorno, `server/room/constants.js`; por defecto 8, como siempre) y a `tools/perf/game_perf.mjs` la opción `GAME_PERF_BOT_COUNT` y un escenario dentro del avión. Esa herramienta estaba rota desde que existe la ventana de Novedades, que en un navegador nuevo se abre sola y tapaba el botón de entrar: ahora la cierra.

### Personajes más baratos cuando hay muchos, sombras del avión y recuadro de la bebida (26 de diciembre de 2026)

Sale de la fase 0: con 49 bots en la bodega del avión la CPU gastaba 71–76 ms por fotograma. El perfil (`GAME_PERF_PROFILE=1`, que ahora reparte la CPU por función y por llamador en cada escenario) dio tres causas.

- **Huesos dentro del avión** (`client/js/player/avatarMatrices.js`). El atajo que evita recalcular un hueso si nada cambió quedaba anulado cuando el soldado cuelga de algo que no es la escena (la bodega, un vehículo): cada pregunta del IK recalculaba la cadena entera. Eran 1 424 multiplicaciones de matrices por soldado sentado y ahora son 189. Se compara la matriz del padre en vez de darla siempre por cambiada. Las poses salen idénticas bit a bit (huella de 49 soldados en una bodega en movimiento, y `AVATAR_BENCH_COMPARAR` en los 26 estados animados en cada fotograma).
- **Multitud** (`animLod.js`, `network.js`). Con todos a menos de 28 m la distancia no rebajaba nada. Ahora cuenta el puesto por cercanía entre los que se ven: del 10 en adelante se animan cada 2, 3 y 4 fotogramas, y del 12 en adelante van sin sombra y con la malla de nivel 1 (35 % de los triángulos). Con 8 bots nadie llega al puesto 10 y no cambia nada. La animación a saltos va ahora por turnos (`animSlot` en `soldierAvatar.js`) para que no se actualicen todos en el mismo fotograma.
- **Sombras en el avión** (`perfRelief.js` `shadowRedrawDue`, `main.js`). El mapa de sombras se rehace cada 2 fotogramas en calidad media y hasta cada 12 con el alivio de rendimiento. En tierra no se nota, pero el avión avanza metros entre un mapa y otro y su sombra se quedaba atrás: parpadeaba. Dentro del avión o de un vehículo se rehace al avanzar 0,5 m. Medido en calidad media con el alivio activo: 38 mapas por segundo en el avión frente a 7 en el suelo.

Medido con `game_perf.mjs`, calidad alta, 1366 × 768, resolución fija, Intel UHD 620, dos corridas de cada una:

| En el avión con 49 bots | Antes | Después |
|---|---|---|
| FPS | 10,1 y 11,8 | 14,0 y 14,3 |
| CPU por fotograma | 76 y 71 ms | 51 y 53 ms |
| Triángulos | 3,1 y 3,4 M | 1,9 y 1,7 M |
| Llamadas de sombra | 170 | 100 |

En el suelo con 49 la CPU queda en 28 ms y el límite es la gráfica (14 FPS; con 8 bots, 17). Lo que queda en el avión: unos 17 ms de dibujo de la escena (422 llamadas, unas 7 por personaje: cuerpo, contorno, arma, guantes y placa), 12 ms de animación y 8 ms de sombras. El material de sombras compartido cambia de programa entre cuerpo y arma (unos 2 ms): no se tocó.

**Bebidas.** No se veían por dos motivos: solo salen dentro de los regalos (17–19 de los 195 de una partida traen una) y el recuadro donde se guarda estaba oculto hasta llevar una. Ahora el recuadro está siempre, con «Bebida 0» (`hud.js`, `style.css`).

Pruebas: `animLod`, `avatarMatrices`, `perfRelief` (casos nuevos) y 93 de animación, personajes y bebidas.

**Suite completa antes de subir (27 de diciembre de 2026).** 2 271 pruebas. Se corrigió lo que venía del commit del pueblo de Salento: `map.salentoTown` va siempre en el mapa (`null` fuera del Valle), porque los escenarios pequeños y el mapa plano deben tener la misma forma que el Valle; y `giftLoot` ya no exige arma a los cofres temáticos de los edificios grandes. La huella del mapa (`mapFingerprint.golden.json` y `DEFAULT_MAP_FINGERPRINT` de `shared.test.js`) se regeneró con las casas rehorneadas. Quedan dos fallos: «salto por ventana en las casas» de `puertasDiaNoche` (en la finca de un cuarto se cruzan 21 ventanas de 24 desde el rehorneado de las casas; resuelto después corriendo el muro del baño, ver «Casas con la luz prendida de noche») y `botsMalecon`, que falla a ratos también en lo ya subido.

## Mochila en forma de rueda, con qué hace cada cosa (27 de diciembre de 2026)

La mochila dejó de ser una lista: ahora es una rueda de ocho sectores. Aún sin commit.

- **Sectores (teclas 1–8, el 1 arriba y en el sentido del reloj):** mano, secundaria, principal 1, principal 2, arrojadizas, curas, bebidas y drones. Un sector sin nada sale apagado y dice «vacío».
- **Manejo.** Apuntar: mover el ratón hacia el sector (por dirección desde el centro) o pulsar su número. Si el sector lleva varias cosas, la rueda del ratón o las flechas del centro pasan a la siguiente («+N» en el sector). Usar: clic, Enter o el mismo número otra vez. `I`, `Esc` o un clic fuera cierran sin hacer nada. En pantalla táctil el primer toque apunta y el segundo usa.
- **Qué hace al usar.** Arma: a la mano. Arrojadiza: queda elegida y en la mano (la `G` la lanza). Cura: se usa. Bebida: queda elegida (la `L` la toma). Dron: se lanza o se va a su cámara.
- **Descripción en el centro.** Nombre, cantidad y qué hace, sacado de los datos del juego y no escrito a mano: daño por bala o por golpe, multiplicador a la cabeza y cargador (`WEAPONS`); daño, radio, mecha o duración de cada arrojadiza (`EXPLOSIVES`); vida y segundos de cada cura (`LOOT_TYPES`, `healDurationMs`); efecto y duración de cada bebida (`DRINKS`). Si cambia el balance, el texto cambia solo.
- **Debajo de la rueda:** una línea con la munición de reserva, el chaleco, el escudo, las miras y el silenciador.
- **Archivos.** `buildWheel`, `wheelFootnote` y `wheelSectorAt` en `client/js/ui/backpackModel.js`; el dibujo y el manejo en `client/js/ui/backpackPanel.js`. `buildBackpack` (la lista por grupos) sigue en el modelo con su prueba, pero ya no se dibuja.
- **En Práctica** se llevan todas las armas: el sector 3 las recorre con la rueda del ratón y el 4 muestra la misma lista.
- Prueba: `mochila` (6 casos). Probado en el navegador en Práctica: apuntar con el ratón, cambiar con la rueda, sacar un arma con clic, elegir una arrojadiza con el número dos veces y cerrar con `Esc`; sin errores en la consola. **No se probó en móvil ni en pantalla ancha.**

## Prueba con botín real y objetos de regalo que no se podían recoger (27 de diciembre de 2026)

Prueba en el navegador de las bebidas, la barra rápida y la mochila con botín de verdad. Aún sin commit.

- **Cómo se probó.** En Práctica (servidor aparte, puerto 3110), yendo con `net.devTeleport` a regalos que traían bebidas y abriéndolos con `E`. Se recogieron chicha y lulada al pasar, sin soltar ninguna; la barra mostró «CHICHA +1», la tecla `6` pasó a «LULADA +1» con su aviso, la `L` la tomó («9 S» y la casilla en su color) y la mochila mostró las dos, con la elegida marcada y el agua de panela apagada.
- **No se pudo en una partida con bots.** Con la ventana del navegador fuera de la vista el juego corre a 2 cuadros por segundo y el personaje murió dos veces antes de recoger nada, sin que ningún bot lo matara (la tabla final mostraba 0 bajas a todos). No se averiguó de qué murió; no se saca conclusión de eso.
- **Fallo encontrado y arreglado: objetos de regalo enterrados.** La tercera bebida quedó en el suelo: el aviso decía «[E] RECOGER AGUA DE PANELA» y ni al pasar ni con `E` se recogía. `openGift` (`server/room/loot.js`) busca hacia un lado un sitio con línea de visión desde el regalo; si en tres intentos no lo hay, dejaba el objeto a 0,6 m sin mirar, y con el regalo sobre un mueble caía dentro del mueble, donde `canPlayerReachLoot` no lo alcanza. Medido abriendo los 195 regalos de un mapa: 5 de 428 objetos sin alcance. Ahora prueba los otros siete lados y, si ninguno sirve, lo deja junto al regalo y a su altura. Tras el arreglo: 0 de 431 y 0 de 428 en dos mapas. Prueba: `regalosAlcance`. Es anterior a los cambios de bebidas de hoy y afecta a cualquier objeto, no solo a las bebidas.
- **Barra rápida en pantallas de hasta 1100 px.** Con una bebida elegida y los dos drones la fila llegaba a las ranuras de armas y la casilla del Halcón quedaba tapada: ahora lo que no cabe baja a una segunda fila (`style.css`).
- **Sin probar todavía:** los regalos con drones y con escudo no se abrieron en la prueba (el teletransporte no dejó al personaje a su alcance; no se investigó), pantalla ancha y móvil.

## Mochila: panel con todo lo que se lleva (27 de diciembre de 2026)

Segunda parte del inventario. Aún sin commit.

- **Qué es.** Un panel con cuatro grupos: armas y munición, arrojadizas, curas y bebidas, protección y equipo (chaleco, escudo, drones, miras y silenciador). Lo que no se lleva sale apagado y no se puede tocar.
- **Cómo se abre.** Tecla `I` (acción `backpack`, reasignable en Ajustes) o tocando la barra rápida con el ratón suelto o en pantalla táctil. Se cierra con `I`, `Esc`, la ✕ o un clic fuera. Suelta el ratón mientras está abierta y lo vuelve a capturar al cerrar. Se cierra sola al morir o caer abatido. La `I` del resumen de muerte no choca: ese solo escucha con el jugador eliminado.
- **Qué hace un toque.** Arma: a la mano (`trySwitchWeapon`). Arrojadiza: queda elegida, la que lanza la `G`. Bebida: queda elegida, la que toma la `L`. Botiquín o venda: se usa y la mochila se cierra.
- **Archivos.** `client/js/ui/backpackModel.js` arma la lista (sin pantalla, se prueba en Node) y `client/js/ui/backpackPanel.js` la dibuja y se redibuja cada 200 ms si cambió algo. La conexión está en `main.js` (`backpackPanel`, `canOpenBackpack`).
- Prueba: `mochila` (4 casos). Probado en el navegador en Práctica (puerto 3110): abrir con `I`, elegir molotov, sacar el AK-47 y cerrar con `Esc` sin que salga el menú de pausa; sin errores en la consola. **No se probó en móvil ni en una partida con botín real.**
- **Pendiente:** en Práctica salen las 22 armas y la lista pide desplazarse; soltar objetos desde la mochila; montar miras por arma.

## Barra rápida: una casilla por cosa (27 de diciembre de 2026)

Primera parte del inventario (la mochila que se abre con una tecla queda pendiente). Aún sin commit.

- **Consumibles** (`.consumables-row` en `index.html`, bajo la vida): las fichas de texto pasaron a casillas `.q-slot` con tecla, icono, nombre y cantidad: botiquín (`H`), venda (`Q`), bebida (`L`) y los dos drones (`J`, `K`). Sin nada que usar la casilla se ve apagada (`q-empty`), no desaparece. La curación no cambia.
- **Bebida:** a la izquierda la elegida y «+N»; a la derecha, los segundos que le quedan a la que se tomó, y la casilla toma su color.
- **Drones:** la casilla dice cuántos hay guardados o «en el aire» (`updateDroneSlot` en `hud.js` lee `droneControl.items` y `active`). Las fichas de abajo a la izquierda (`drone-chips`) ya no se muestran: `refreshChips` solo las oculta.
- **Arrojadizas:** la ficha «G Bomba» se quitó; la ranura 5 de las armas muestra el tipo elegido, su cantidad y «+N» de los demás (`updateThrowableSlot`, nombres cortos en `THROWABLE_SHORT`). Una arrojadiza nueva necesita su nombre corto ahí.
- **Ancho:** hasta 1100 px de pantalla las casillas van sin nombre (queda el icono; la bebida sí lo conserva) para no llegar a las ranuras de armas.
- Probado en el navegador en Práctica (servidor aparte, puerto 3110) a ~1024 px de ancho: casillas, drones y bebida elegida con efecto. Las bebidas y el dron se pusieron a mano desde la consola; **no se probó recogerlos en partida, ni en pantalla ancha, ni en móvil**.
- La mochila se hizo después (ver arriba).

## Bebidas: una de cada una y tecla para elegir (27 de diciembre de 2026)

Antes se llevaba una sola bebida. Ahora se lleva una de cada una (hasta tres). Aún sin commit.

- **Servidor.** `p.drink` (texto) pasó a `p.drinks` (lista de ids, en el orden en que se recogieron). `takeDrinkItem` la recoge siempre al pasar si no lleva esa; ya no hay cambio a mano ni se suelta ninguna. `handleDrink(id, wanted)` toma la pedida si la lleva y, si no, la primera. El campo privado de `SELF_STATE` y de `LOOT_PICKED` es `drinks`.
- **Elegir.** Cuál toma la `L` lo guarda solo el cliente (`drinkSel` en `controller.js`); la tecla `6` pasa a la siguiente (`cycleDrink`) y sale un aviso con su efecto. `C2S.PLAYER_DRINK` lleva `{ drink }`, saneado en `validation.js`. Ayudas en `shared/drinks.js`: `carriedDrinks`, `drinkToTake`, `nextDrink`.
- **HUD.** El recuadro muestra la elegida y «+N» con las demás. El aviso del suelo dice «RECOGER» o «YA LLEVAS…»; el caso «CAMBIAR» se quitó.
- **Hay que reiniciar el servidor:** cambian `shared/protocol.js` y `shared/snapshotCodec.js`.
- Prueba: `bebidas` (11 casos). También pasaron `snapshotCodec`, `pingsYBotTactics`, `connections`, `gunGame` y `downed`, el lint de los archivos tocados y los tipos. **No se probó en el navegador.**
- **Pendiente:** en móvil no hay botón para elegir (el botón «Bebida» toma la elegida, que es la primera recogida). Se resuelve con el inventario propuesto: una rueda o barra donde se toca la bebida.

## Bebidas: el aviso dice por qué no se recoge (26 de diciembre de 2026)

Un jugador reportó que no podía agarrar las bebidas. Aún sin commit.

- **Qué pasaba.** La recogida funciona: en una simulación del servidor se abrieron los 195 regalos de un mapa y las 18 bebidas que cayeron se podían recoger al pasar. El problema es la regla de llevar una sola, que el juego no explicaba. Con una bebida encima, la del suelo no se recoge al pasar; si es de otra clase hay que cambiarla con E, y si es de la misma no se recoge de ninguna forma. El aviso decía siempre «[E] RECOGER» y, con una igual, la tecla no hacía nada. En Práctica se nota más: tomar la bebida no la gasta, así que tras la primera ya no se recoge ninguna otra al pasar.
- **Arreglo.** `drinkPickupCase` (`shared/drinks.js`) da el caso y `client/js/world/loot.js` lo dice: sin bebida, «[E] RECOGER CHICHA»; con otra, «[E] CAMBIAR AGUA DE PANELA POR LULADA»; con la misma, «YA LLEVAS CHICHA · [L] PARA TOMARLA». La regla del servidor no cambia. Prueba: `bebidas`.
- **Comprobado en Práctica:** recoger sin llevar ninguna («Recogido: Chicha» y su indicador en el HUD) y el aviso y el cambio con E llevando otra. El caso de la misma clase solo con la prueba: no salieron dos iguales en el suelo.
- Decidido el 27 de diciembre: se lleva una de cada una (ver arriba).

## Paracaídas: el cuerpo colgado se mece (26 de diciembre de 2026)

Con el paracaídas abierto el cuerpo quedaba en una postura fija («vertical estricta», `animation.js`): piernas quietas, sin vaivén. Aún sin commit.

- **Qué hay.** `client/js/player/chuteSwing.js`: un péndulo con rebote para el tronco (0,55 vaivenes por segundo) y otro, más suelto, para las piernas. Al acelerar, frenar o virar el cuerpo se atrasa, se pasa y vuelve; las piernas reciben el empujón al revés y tardan en seguirlo. Al abrirse la tela hay un tirón: el tronco se va atrás y las piernas adelante. Quieto, sigue un mecido lento de fondo con desfase distinto por jugador, y cada pierna se mece por su lado. Al frenar (S) las dos manos bajan los mandos y las piernas se recogen adelante; al virar baja la mano de ese lado y la cabeza mira hacia allá.
- **Dónde se aplica.** `soldierAvatar.js` lo avanza junto al estado aerodinámico y lo suma a `flight` (giro desde los hombros, `CHUTE_HARNESS_UP`, no desde la cintura), a las piernas, la columna, el cuello y las manos; la tela acompaña un 30 %. Entra y sale con `aero.chuteWeight` y al tocar el suelo se apaga sin rebote. Es solo dibujo: no toca la simulación, la zona de impacto ni la cámara. Vale para el jugador propio en tercera persona y para los demás.
- **Medido en Práctica** (soldado, tela normal, abriendo a 190 m): en la apertura el tronco se va 9° atrás a los 0,3 s y los pies 32 cm adelante, y a 1,1 s ya rebotaron 14 cm al otro lado. Pasados 9 s, con el mecido de fondo anterior al último ajuste: 2,2° de cabeceo y de balanceo y 5 cm en los pies; después se subió un 30 %. Prueba: `paracaidasVaiven`.
- **Sin probar:** el último ajuste del mecido de fondo en el juego (solo con la prueba), los paracaídas de una mano (sombrilla, globos) y la bicicleta, y verlo en otro jugador. En las pruebas con el navegador la tecla F quedaba pegada y cerraba la tela: es del arnés de prueba, no del juego.

## Cultivos sin árboles en medio y disparo al correr (26 de diciembre de 2026)

Dos ajustes pedidos tras jugar el pueblo. Aún sin commit.

- **Parcelas de café despejadas.** El rectángulo de cada parcela solo existía en el dibujo del cliente, así que el reparto de naturaleza no lo conocía y dejaba palmas, árboles, rocas, muros, barriles o bancas en medio de las hileras (de 11 a 22 objetos por mapa en las semillas medidas). Ahora el rectángulo está en `shared/map/coffeePlots.js` y `buildProps` (`shared/map/props.js`) quita lo que cae dentro, con 1 m de margen: el objeto reserva su sitio como antes, pero no choca, no entra en su lista y al final se borra su reserva (`SpatialExclusionGrid.unregister`), para que las hileras sigan de largo. Hecho así, el resto del mapa queda exactamente donde estaba: comparado con el mapa anterior en tres semillas, ningún objeto se movió. Los árboles del borde y de las esquinas se quedan. Prueba: `cultivosLibres`.
- **Disparar corriendo.** Antes se disparaba en pleno esprint con el arma cruzada delante del pecho (tercera persona) o bajada (primera). Ahora cada disparo de un arma de fuego corta el esprint 0,4 s (`MOVEMENT_CONFIG.sprintFireHoldSec`): el arma sube a apuntar y el personaje sigue al trote (5,5 m/s en vez de 8,2), sin detenerse; si se deja de disparar con Shift apretado, vuelve a esprintar. No aplica a puños, armas blancas ni granadas. El cliente lo marca en cada paso con el botón nuevo `PLAYER_INPUT_BUTTONS.FIRE_HOLD` (noveno bit: la máscara de `server/validation.js` pasó de `0xff` a `0x1ff`), así que la predicción y el servidor simulan lo mismo. En tercera persona el arma sube desde el primer tiro aunque el cuerpo aún no haya frenado (`justFired` en `selectCarryPose`). Prueba: `dispararCorriendo`.
- **Zona del Cocora en 6 minutos.** `STORM_PHASES` (`shared/config.js`) pasó de 3 min 17 s a 6 min desde que todos aterrizan hasta el cierre total: esperas de 70, 45, 35, 25 y 20 s (antes 28, 18, 15, 12 y 10) y cierres de 48, 38, 32, 26 y 21 s (antes 32, 26, 22, 18 y 16). Los radios y el daño de cada fase no cambian. El borde va a 1,8-2,5 m/s (antes 2,4-3,75). El Gran Malecón (5 min 34 s) y los escenarios pequeños (3 min 35 s) quedan igual.
- **Prueba de las marcas.** `pingsYBotTactics` fallaba desde que la `L` toma la bebida: exigía que `input.js` no nombrara `KeyL`. Ahora comprueba que la `L` no marca y que sí llama a `tryDrink`.
- **Sin tocar:** las construcciones de época pueden caer en una parcela (pasa en la semilla 12345): moverlas cambia el reparto de todo lo que viene después. Los bots no usan el botón (se mueven con su propia lógica).
- **Sin probar:** disparar corriendo con otra persona mirando (los tiempos se revisaron en Práctica y con pruebas, no en una partida con gente).

## Bebidas con efecto temporal (25 de diciembre de 2026)

Tres bebidas que dan una ventaja por unos segundos. Se lleva una sola, se toma al instante con `L` (botón táctil «Bebida») y todo lo decide el servidor.

| Bebida | Efecto | Dura |
|---|---|---|
| Agua de panela | La zona no quita vida | 20 s |
| Chicha | El daño recibido baja un 35 % (nunca a menos de 1; no cubre la zona, ahogarse ni abandonar) | 15 s |
| Lulada | +5 de vida por segundo, también peleando | 12 s |

- Catálogo y reglas del daño en `shared/drinks.js`; recoger, tomar y la curación en `server/room/drinks.js`. El daño se cambia en un solo sitio, al comienzo de `damagePlayer` (`combat.js`).
- En el botín son el tipo `drink` con la bebida en `variant`. Cada mapa trae 5 de cada una mezcladas con el catálogo, más un 4 % del botín al azar (le quitó 1 punto a la munición y a las vendas y 2 al botiquín). Con una encima, otra solo se cambia a mano (`E`) y la vieja queda en el suelo. Los bots no las recogen.
- La que se lleva viaja en `SELF_STATE` (`drink` en `PLAYER_PRIVATE_FIELDS`). Al tomarla sale `S2C.DRINK_USED` a toda la sala: el HUD del dueño muestra la bebida y los segundos que quedan, y a los demás se les dibuja un aro y un halo del color de la bebida (`client/js/world/drinkAura.js`). Quien entra a mitad de un efecto ajeno no ve ese aro.
- Al morir el efecto se apaga; la bebida que se llevaba sin tomar se pierde (no va a la caja del muerto). En Práctica no se gasta.
- En el suelo es una totuma hecha por código con el líquido del color de la bebida.
- Prueba: `node --test test/bebidas.test.js`. Probado en el navegador en un servidor aparte: salen en los regalos, la totuma se ve, y el aviso y el contador del HUD funcionan. No se probó con dos jugadores a la vez (el aro visto por otro) ni en móvil.
- Al correr las pruebas vecinas fallaron dos que no son de este cambio, sino del pueblo que otro chat está integrando: `arbolitosCasas` (el arbolito de `casa_pueblo_terraza` queda fuera de un cuarto) y `giftLoot` «todos con arma» (un cofre con chaleco y venda, sin arma).
- **Pendiente:** súper salto y bebida de velocidad (tocan `playerController.js` y la predicción), y darle movimiento a la pose del aire antes de eso.

## Edificios del pueblo de Salento: escuela, centro médico, bar y casa con terraza (25 de diciembre de 2026)

Cuatro edificios nuevos por código en la calle del pueblo, destructibles como las fincas, con varios cofres adentro. Sin commit.

| Carpeta (`Modelos 3D/Elementos 3D/Casas 3D/`) | Clave | Medida | Qué trae |
|---|---|---|---|
| `pueblo-casa-terraza` | `casa_pueblo_terraza` | 12,7 × 18,0 m | Sala, alcoba, cocina, baño, patio lateral, patio trasero y terraza sobre cocina y baño (escalera desde el patio) |
| `pueblo-centro-medico` | `centro_medico_pueblo` | 14,9 × 17,6 m | Sala de espera, consultorio, urgencias con tres camillas, botica, baño y patio |
| `pueblo-escuela` | `escuela_pueblo` | 25,6 × 20,0 m | Dos pabellones con el patio en medio: 4 salones, recepción, baños y pasaje al portón de atrás. Sus 25 ventanas son solo el vano |
| `pueblo-bar` | `bar_pueblo` | 13,0 × 17,0 m | Salón con barra, billar y mesas, bodega, baño y patio con pérgola |

- **Estilo.** Fachada a +Z, andén propio de adoquín de arcilla de 20 × 10 cm en espina de pescado con remate `Anden_Sardinel` (2,0 m de fondo, a 0,18 m), piso a 0,28 m, puertas de 2,60 m, ventanas a 1,0 m del piso sin reja, y por dentro baldosa de 20 × 20 cm en ajedrez blanco y negro o de un solo color. El damero rojo y crema del andén se probó y no gustó. Reglas en la sección 6 de `docs/CREAR_CASAS_3D.md`.
- **En la calle** (`shared/map/salentoTown.js`). Norte: casa con terraza y bar pegados, callejón, escuela, finca de bloques. Sur: centro médico y casa con terraza pegados, callejón, finca modular v1, choza. Los edificios de pueblo (`TOWN_BUILDINGS`) van sin retiro, con el andén al borde de la calzada, y pared con pared con otro de pueblo (`joint`) salvo que la fila traiga `'callejon'` entre los dos. Solo salen en la calle: el reparto de casas por el valle los excluye, así que las demás fincas del mapa quedaron donde estaban.
- **Cofres** (`HOUSE_CHESTS` en `shared/map/destructibleHouses.js`, `h.chests`). Además del regalo del arbolito: 6 en la escuela, 4 en el centro médico, 3 en el bar, 3 en la casa con terraza y 2 en cada finca modular. Van en el piso de adentro, bajo techo, entre paredes, y cada uno lo más lejos posible de los demás (caen en cuartos distintos). El servidor los llena por tema (`HOUSE_CHEST_LOOT` en `server/room/loot.js`): curaciones en el centro médico, bebidas y granadas en el bar, armas en la escuela. Llevan `houseChest`, no `houseGift`. Son regalos porque en Navidad todo el botín va en regalos; cuando el evento se quite, serán cofres como el resto. En el pueblo quedan 29 de estos (8 de arbolito y 21 cofres) más el botín suelto.
- **Vanos abiertos.** Una ventana sin vidrio ni hojas se marca en el modelo con una caja invisible `vano_<nombre>` del tamaño del hueco. El horneado la escribe en `windows` con −1 contraventanas y el mapa le pone solo el alféizar (`sill` sin `windowId`), que `vault.js` salta como un muro bajo. No hay vidrio que romper ni entrada en `map.windows`.
- **Entre cuatro paredes** (`isEnclosed`). Tres arreglos que salieron al poner los edificios: los rayos avanzan de a 0,2 m y se saltaban un vidrio o una puerta de 8 cm (ahora tienen margen), van a 0,45 y 0,9 m del sitio en vez de a 0,5 justos (corrían por el borde de las cajas de 0,25 m y el resultado dependía del redondeo) y son cinco, de los que deben dar cuatro (una columna ancha tapaba dos de tres). El arbolito de algunas fincas se corrió medio metro.
- **Herramientas.** `tools/revisar_casa.mjs <carpeta>` revisa un modelo por código contra las reglas sin hornearlo; `tools/capturar_casas.mjs <carpeta>` saca desde el visor frente, calle, andén, atrás, planta, corte e interiores (`vistas.json` de la carpeta); el visor abre con `?casa=<carpeta>` y expone `window.__visor`. El visor y el horneado aceptan generadores con pueblo, escuela, medic, hospital, tienda, iglesia o cantina en el nombre.
- **Medidas** (`node tools/medir_casas.mjs --id <clave>`): techos de 3,3 m o más y puertas de 1,5 × 2,6 m en los cuatro. Quedan por debajo del mínimo de 4,5 m los baños y bodegas, y los cuartos del centro médico (4,0 a 4,4 m de muro a muro por el grueso de la colisión).
- **Comprobado.** `edificiosPueblo` (nueva, 4), `puebloSalento`, `arbolitosCasas`, `fincasDestructibles`, `puertasDiaNoche`, `paracaidasCasas`, `medirCasas`, `helicopterController`, `drones`, `vaultObstacles`, `mapFingerprint` y `shared` (huella nueva): 103 de 103; lint y tipos bien. La suite completa no se volvió a correr. En Práctica (servidor de prueba) se ven los edificios en la calle, se entra a la escuela y están los regalos; capturas en `capturas/pueblo/juego_*.jpg`.
- **Andén de las fincas de la calle** (26 de diciembre). Las tres fincas de la calle (de bloques, modular v1 y choza) tienen una losa de adoquín igual a la de los edificios de pueblo: 18 cm de alto, hilada de remate de 10 cm hacia la calzada, del ancho del lote. No va en el modelo (esas fincas también salen por el valle): la define `salentoTownSidewalks` en `shared/map/salentoTown.js`, choca como caja pisable `town_sidewalk` desde `destructibleHouses.js` (después de levantar las casas) y la dibuja `client/js/world/townSidewalks.js` en una sola malla, con las dos texturas de `textures.ts` de los modelos repetidas en el cliente. Como la finca no llega al borde de su lote (el alero sobresale), la losa sigue hasta lo primero firme que encuentra, medido por tramos de 0,5 m: 2,65 m en la modular, 2,9 m en la choza (2,0 m frente a sus gradas) y 2,0 m en la de bloques, cuya base queda a 2,9 m y deja un antejardín empedrado (tope `maxReach` de 1,25 m). El mapa lo trae en `map.salentoTown` (`y`, `sidewalks`). Pruebas: una nueva en `puebloSalento` (5 de 5), y 72 de 72 con las de casas, regalos, drones, helicóptero y huella (regenerada). En Práctica: se ve del mismo color que el andén vecino y el personaje queda a 0,18 m sobre la calle sin correcciones.
- **Pendiente.** Las fotos de carga del Cocora son anteriores al pueblo. No se probó de noche ni en otro equipo, ni el salto por los vanos con el personaje en pantalla (sí en la prueba). `casa-pueblo-colombiano` (de otro chat) sigue con `NO_INCLUIR` y no pasa `revisar_casa` (1,02 m corrida en z; puerta del baño de 1,10 × 2,38 m).
- Prueba de drones: «el Atlas estrellado contra una casa» apuntaba a la primera casa de la lista, que con el pueblo quedó a más de `maxRange` del dueño. Ahora busca un muro liso (`findFincaWall`) y pone al dueño al lado.

## Personajes: vuelven los huecos y su causa (25 de diciembre de 2026)

Reporte: los personajes volvían a mostrar huecos por los que se veía el fondo.

- **Causa:** la limpieza de los `.glb` del 19 de diciembre (`tools/ajustes_skins_p2.mjs`, commit `152e5db`) pasó a material de una cara los cuerpos «cerrados». Siete de ellos no lo aguantan: con el brazo arriba la piel de la axila y del hombro se dobla sobre sí misma, esas caras quedan de espaldas y no se dibujan. El arreglo del 23 de diciembre midió cuatro posturas y no los vio.
- **Cuerpos y posturas:** selva (hasta 1,8 % del cuerpo), oficial (1,1 %), montaña (2,4 %), Abelardo (1,2 %), La Garra (0,7 %), ejecutiva (0,75 %) y cuñado (0,3 %). Lo peor: paracaídas, caída libre, trepar, saltar la baranda, nadar y los bailes del caballito y la raya; en los uniformes y Abelardo también corriendo (0,4 %). Los otros 13 cuerpos, 0 % (scout y operadora, 0,05 %: un píxel de borde).
- **Arreglo:** esos siete vuelven a material de dos caras, como estaban antes del 19. Lista `FOLDED_ARMPITS` en `tools/lib/bodySides.mjs` (ahí están también `OPEN_GARMENTS` y `OPEN_SEAMS`, que antes vivían en `ajustes_skins_p2.mjs`); la herramienta se las pone y ya no los devuelve a una cara. Los pesos no cambian. Después: 0 % en los 20 cuerpos y las 37 posturas.
- **Probado y descartado:** cerrar las costuras de selva, oficial, montaña y Abelardo con `close_skin_seams.mjs`. Tras volver a difundir los pesos quedan casi las mismas costuras (montaña 13 de 13, Abelardo 3 de 4, oficial 2 de 4), el fondo visto casi no baja (montaña 2,4 → 2,1 %) y a selva le sube las láminas de 45 a 54. De paso, en montaña esa difusión baja el peor estiramiento de 24 a 7,4 cm (trepar): queda en Pendientes, no se aplicó.
- **Herramienta nueva `tools/medir_huecos.mjs`:** dibuja cada cuerpo en las posturas del banco de capturas desde 8 ángulos y 3 alturas, con el material del juego y con dos caras, y cuenta el fondo que se ve a través. `--fotos` guarda la peor vista con el hueco en rojo. Tarda unos 40 s por cuerpo. No ve las rajas de un cuerpo que ya es de dos caras.
- `tools/capture_personajes.mjs` acepta `--glb <carpeta>` para capturar con otros `.glb` (antes y después).
- Prueba nueva en `test/skinSeams.test.js`: los cuerpos de `TWO_SIDED` llevan material de dos caras.
- Evidencia (no va a git): `capturas/huecos/` (`antes`, `despues`, `antes_marcados` y las dos mediciones).
- Sin probar: dentro de una partida y en la Intel UHD 620. Las dos caras dibujan también el interior de siete cuerpos; no se midió el costo en FPS.

## Pueblo de Salento (25 de diciembre de 2026)

- **Qué es.** Una calle empedrada de 10 m que sale de la plaza de Salento hacia el este, con cuatro casas a cada lado, de frente a la calle, a la altura de la plaza. Antes había dos casas sueltas alrededor de la plaza; el valle pasa de 9 a 15 casas (las otras 7 fincas quedaron donde estaban, con el mismo tipo y el mismo giro).
- **Por qué al este.** La plaza es una meseta: por el oeste y el norte el terreno cae hasta 10 m en 20 m; al este el desnivel es de 2 a 5 m en las tres semillas medidas, y por ahí salía el sendero al Caserío La Quebrada, que ahora arranca al final de la calle.
- **Cómo.** `shared/map/salentoTown.js` tiene el trazado (`SALENTO_TOWN`: qué casa va en cada lote, eje y ancho de la calle). `buildings.js` nivela y empiedra el rectángulo del pueblo y lo reserva antes de las edificaciones de época y de los árboles. `destructibleHouses.js` levanta las casas en sus lotes con la misma función que las demás (`raise`); las dos entradas de Salento de `HOUSE_POIS` gastan sus sorteos sin colocar nada, para no mover el resto. El cliente no cambió.
- **Qué casas.** Tres `finca_destructible_v2`, dos chozas, dos `finca_destructible` y una `finca_modular_v1`: unos 58 000 triángulos entre las ocho. Las modulares pesan 19 000 cada una; por eso solo va una.
- **Paracaídas.** El tope del descenso (`playerController.js`) anulaba el paso cuando el choque lo movía de más, pero si el jugador ya pisaba un muro (uno que un instante antes le quedaba a la altura de un escalón) se quedaba montado en él y aterrizaba ahí. Al anular un paso ahora se le saca de lo que pise. En las 15 casas, 4086 descensos simulados: ninguno dentro de un muro ni con saltos de más de 1 m.
- **Medido.** Mapa en 1,6 a 2,4 s (igual que antes). En el navegador de prueba, 30 a 32 FPS en la calle con las ocho casas y el árbol a la vista. No se midió en otro equipo.
- **Pendiente.** Faroles y bancos en la calle; las fotos de carga del Cocora son de antes del pueblo (`node tools/capture_cargas.mjs --mapas cocora`). Las huellas del mapa se regeneraron a propósito. Pruebas: `puebloSalento`, `fincasDestructibles`, `paracaidasCasas`, `mapFingerprint`.

## Casas: abiertas de día, cerradas de noche, y salto por ventana (25 de diciembre de 2026)

- **De día y de noche** (`applyHouseOpenings` en `server/room/interactables.js`, llamado en `beginMatchMap`). Al empezar la partida, si es de día, quedan abiertas el 40 % de las puertas de las casas y el 50 % de las ventanas (sus dos contraventanas juntas): `HOUSE_OPEN_DAY`. Sale de la semilla del mapa y del id de cada puerta, así que es igual para todos. De noche todo empieza cerrado: una puerta abierta delata que alguien pasó. Es solo el comienzo; después se abren y cierran como siempre. El cliente no cambió: recibe el estado en `doors` al empezar.
- **Salto por ventana.** La animación de cruzar una ventana rompiendo el vidrio (`VAULT_WINDOW`) no se disparaba en ninguna casa del Cocora: `shared/physics/vault.js` la activa con un colisionador `sill` que lleve `windowId` y las casas no creaban ninguno. Ahora cada ventana tiene su alféizar (`shared/map/destructibleHouses.js`), que pertenece al fragmento de su muro y se va con él.
  - Con las contraventanas cerradas no se cruza (`shuttersClosed`): se abren con E o se rompen a tiros.
  - Un alféizar a más de 1,38 m y hasta 1,8 m de los pies (`SILL_CLIMB_MAX`) se trepa, con la animación de trepar: es el caso de las casas sin corredor en ese lado, donde el terreno queda bajo el piso.
  - Medido con un jugador simulado que camina hasta cada ventana: se cruzan 29 de 44. Todas las de `finca_destructible_v2`, 12 de 16 en la modular v1 y 5 de 8 en la v2. Las de la choza quedan a 2 m del terreno; en otras estorba una jardinera bajo la ventana o un mueble del otro lado.
- La huella del mapa se regeneró a propósito (hay un colisionador más por ventana). Pruebas: `puertasDiaNoche`, `vaultObstacles`, `fincasDestructibles`.

## Arbolito de Navidad con regalo en cada casa (25 de diciembre de 2026)

- **Qué es.** Cada casa del Cocora tiene dentro un arbolito de Navidad de 1,68 m con una cajita de regalo al pie, que siempre está. Lo que entrega depende de la casa (`HOUSE_GIFTS` en `server/room/loot.js`): la choza, un arma y munición; la finca modular grande, la más escasa de tres armas, con mira si admite, más chaleco, escudo y botiquín.
- **Mapa** (`shared/map/destructibleHouses.js`). `h.tree` y `h.treeGift`: entre los sitios libres de la casa (los mismos del botín, rejilla de 0,5 m) se elige el más lejano de las puertas que esté dentro de un cuarto (`isEnclosed`: tres rayos por lado a 1,5 m del piso, por encima de las barandas; sin eso caía en el corredor) y, si se puede, a 2,5 m del botín suelto. Solo choca el tronco (cilindro de 20 cm, etiqueta `house_tree`). La huella del mapa se regeneró a propósito.
- **Servidor.** `spawnHouseTreeGifts`: un regalo por casa, aparte de los 150 del valle (son 9 más), con `scale` 0,5 y `scatter` 1,3 m para que sus objetos caigan dentro del cuarto.
- **Cliente.** `client/js/world/miniTree.js` dibuja los arbolitos por código (unos 400 triángulos cada uno, todos en dos llamadas; las luces y la estrella no dependen de la luz del escenario y se ven de noche). No usa el modelo del árbol grande: su versión liviana tiene 60 000 triángulos en 235 piezas. `giftBatch.js` y `loot.js` aceptan `item.scale`.
- `tools/medir_casas.mjs` no cuenta el tronco como muro. Pruebas: `arbolitosCasas`, `regalos`, `giftBatch`, `mapFingerprint`.

## Fincas modulares: techos y altillo más altos (25 de diciembre de 2026)

- **Qué pasaba.** En el altillo de la modular v2 había 1,80 m libres de mediana, lo que mide el personaje: iba rozando el techo y la cabeza se metía en las vigas. Las piezas sí tienen choque (se comprobó pieza por pieza contra la colisión). Abajo el techo estaba a 2,55 m con puertas de 2,5 m.
- **Horneado.** Opción nueva `casa.json` `alto`: escala solo la altura, después de ajustar la puerta, igual que `ancho` en horizontal. La v2 quedó en 1.19 y la v1 en 1.14.
- **Por qué no 1.25.** Con 1.25 el piso (0,375 m en la v2, 0,26 m en la v1) cruza un nivel de la rejilla de colisión, de 15 cm: el personaje quedaba 13 cm sobre el piso que se ve, con un escalón entre corredor y sala, y fallaban `fincasDestructibles` (área de piso) y `helicopterController` (base más alta que el escalón de un vehículo). El tope es 1.20 en la v2 y 1.154 en la v1.
- **Resultado en la v2.** Techo de abajo de 2,55 a unos 3,0 m; puertas de 2,97 m de alto; ventanas a 1,10 m del piso. La escalera se sube caminando (peldaños de 30 cm en la colisión).
- **Altillo de la v2 despejado (cambios en el modelo).** Subir la casa no quitaba las vigas del paso, porque suben con ella: el piso del altillo está a 2,92 m del modelo y los tirantes a 3,40 m, a media pierna. Se editó `Modelos 3D/Elementos 3D/Casas 3D/V2_modular-colombian-farmhouse-model/src/engine/fincaBuilder.ts` (esa carpeta no va a git; hay copia del original en `capturas/casas/fincaBuilder_v2_antes_del_altillo.ts.txt`):
  - Los tres tirantes bajos de las cerchas (x = −2, 0 y 2, de muro a muro) quedan en uno solo, el del centro, y solo sobre la sala.
  - Las dos vigas de amarre de `core_ring_beams` en x = ±2 ya no entran al puente del altillo: quedaban 37 cm sobre su piso y el personaje las usaba de peldaño para treparse a la baranda.
  - El puente pasa de 1,00 a 1,60 de fondo (de 1,4 a 2,3 m en el juego): con 1 m libre entre barandas el personaje, de 76 cm, se enganchaba en los postes.
  - El baúl y las dos cajas del altillo van al fondo, bajo el alero, donde no se cabe de pie.
- **Altillo de la v2, medido.** De 33 m² en cinco pedazos a 56 m² en dos zonas (40 m² entre el centro, el ala este y el puente; 16 m² en el ala oeste), con el techo entre 2,1 y 2,7 m. Simulado con la física del juego: sube la escalera y gira a cada lado, cruza el ala este (8 m) y el puente de punta a punta. Pegado del todo a una baranda todavía puede engancharse en un poste; es de la colisión de las barandas, no del altillo.
- **La v1.** Su cuarto bajo pasa de 2,55 a 3,0 m, pero el altillo sigue sin altura: en el descanso de la escalera no hay 1,8 m libres y el personaje no termina de subir de pie. Ya pasaba antes del cambio. Queda por decidir si se cierra la subida o se deja para entrar agachado.
- `tools/medir_casas.mjs --piso <altura>` mide un altillo o segundo piso. Pruebas: `medirCasas` (sube la escalera de la v2 y mide el altillo), `fincasDestructibles`, `helicopterController`, `mapFingerprint` (huella regenerada a propósito).

## Casas: muros sin rendijas entre bloques (25 de diciembre de 2026)

- **Qué pasaba.** La finca destructible v2 arma sus muros con bloques 3 cm más chicos que su casilla y la choza con tablas 2 cm más bajas: entre pieza y pieza quedaba una rendija por la que se veía el exterior (100 rendijas en la v2 y 117 en la choza, contadas con rayos sobre el modelo horneado). En la v2, además, cada bloque llevaba la textura entera y el muro de cal se veía como una cuadrícula.
- **Horneado (`tools/bake_casas_3d.mjs`).** Dos cajas del mismo material a menos de 5 cm (`casa.json` `juntas`) quedan a ras, y las tablas giradas unas décimas de grado quedan rectas. `casa.json` `{ "muroContinuo": 2 }` (puesto en la v2) hace correr la textura por todo el muro, repetida en espejo cada 2 m. Las casas se comprimen con una sola rejilla para todo el modelo (`quantizationVolume: 'scene'`): con una rejilla por pieza, dos piezas a ras quedaban a décimas de milímetro y se colaba la luz. Montarlas 2 mm no sirve: las dos caras en el mismo plano parpadean si tienen tonos distintos.
- **Resultado.** v2: 0 rendijas. `finca_destructible`: 0 (tenía 9 de menos de 2 mm). Choza: de 117 a 21, las de las esquinas (la tabla no llega al poste, que es de otro material) y cinco del muro del fondo; los paneles de paja del techo, que van inclinados, siguen dejando pasar algo de luz. Las modulares no tienen cajas sueltas; les quedan 5 y 2 rendijas de menos de 5 cm junto a marcos. Los cinco `.glb` pesan 0,5 MB más en total.
- Se hornearon las cinco casas y la colisión; la huella del mapa se regeneró a propósito. Pruebas: `medirCasas` (cuenta las rendijas), `eraCollisionProxy`, `fincasDestructibles`, `mapFingerprint`.

## Casas: medidas mínimas por dentro y herramienta para medirlas (25 de diciembre de 2026)

- `tools/medir_casas.mjs` mide cada casa del Cocora con la colisión del juego: cuartos (de muro a muro y sin muebles), altura del techo, corredores, puertas y ventanas, y dice qué queda corto. Con `--plano` dibuja la planta en texto. No cambia nada del juego.
- Las medidas mínimas y las reglas de diseño para casas nuevas están en [docs/CASAS_3D.md](docs/CASAS_3D.md), «Que no se sienta pequeña por dentro»: cuartos de 4,5 × 4,5 m, 3 × 3 m sin muebles, techo a 3,2 m, puertas de 1,4 m y corredores de 2,5 m. `docs/CREAR_CASAS_3D.md` quedó con las mismas cifras.
- Resultado de las cinco casas antes de tocarlas: `finca_destructible` cumple salvo los corredores (2,3 m); la choza tiene las ventanas a 1,59 m del piso; `finca_destructible_v2` tiene el techo a 3,0 m; las dos modulares quedaban cortas en cuartos, puertas interiores (1,22 a 1,36 m) y, la v2, en techo (2,55 m con puertas de 2,5 m).
- **Fincas modulares más anchas.** Ya estaban en `ancho` 1.3; la v1 pasó a 1.49 (salón de 4,8 × 6,0 a 5,5 × 7,5 m, puertas interiores de 1,22 a 1,40 m, corredor de 2,5 a 3,0 m libres) y la v2 a 1.38 (salón de 4,3 a 4,5 m de lado corto, puertas interiores de 1,29 a 1,37 m). El tope lo pone la puerta de entrada: es una sola hoja estirada y el juego cuenta con que no pase de 2,5 m (quedó en 2,48 m en las dos). Con 1.5 la de la v2 llegaba a 2,7 m. Siguen cortos los cuartos laterales y el techo de la v2 (2,55 m): eso pide cambiar el modelo. Se hornearon de nuevo los dos `.glb`, `casas3d.data.js` y la colisión; las huellas del mapa se regeneraron a propósito (`mapFingerprint.golden.json`, `shared.test.js`).
- **Paracaídas contra el alero.** Con la v1 más ancha, 1 de 286 descensos dirigidos contra la casa terminaba dentro de un poste del altillo: el choque sacaba el cuerpo de una caja del alero por la cara más cercana y, de caja en caja, lo llevaba 2 m adentro en un solo paso. En `shared/physics/playerController.js`, durante la caída libre y el paracaídas, un paso en que el choque lo mueve más de lo que quiso avanzar más su radio se anula: sigue bajando donde estaba y se apoya en lo que tenga debajo. `test/paracaidasCasas.test.js` ahora prueba las cinco casas (antes dos).
- Pruebas: `medirCasas`, `paracaidasCasas`, `fincasDestructibles`, `mapFingerprint`.

## `npm start` toma el puerto de un servidor viejo (25 de diciembre de 2026)

El 25 el arranque falló cinco veces con `EADDRINUSE` porque el 3000 lo tenía un servidor que había quedado abierto.

- Con el puerto ocupado, el servidor pregunta `/health`: si responde otro servidor de este juego y el arranque viene de una terminal, lo cierra y toma el puerto (`server/portTakeover.js`). Saca a quien esté en el viejo.
- Sin terminal (una prueba, un chat) no lo toca: dice qué proceso lo tiene y sale. `TOMAR_PUERTO=1` o `0` lo fuerza. Si lo ocupa otro programa, tampoco se toca.
- Probado con dos servidores en el 3190; el camino de la terminal real no se probó desde aquí. Prueba: `node --test test/tomarPuerto.test.js`.
