# Contexto del proyecto para cualquier chat

Battle royale en el navegador, "Batalla en el Cocora". Node con Socket.IO en el servidor, Three.js sin empaquetador en el cliente y código compartido en `shared/`.

Lee esto antes de cambiar algo. Dice qué hay, qué depende de qué y qué se rompe.

- Cambios de la rama que aún no están en `main`, y pendientes: [CAMBIOS.md](CAMBIOS.md)
- Arquitectura general: [CONTEXTO.md](CONTEXTO.md). Es anterior al Gran Malecón; si contradice al código, manda el código.

## Reglas de trabajo

- Responde en español.
- Trabaja en esta carpeta, sin worktrees aparte.
- No hagas commit ni push si no te lo piden.
- Puede haber trabajo sin commit de otros chats: no uses `git checkout`, `git restore`, `git reset`, `git stash` ni `git clean` sobre archivos que no son tuyos.
- Varios chats editan a la vez. Vuelve a leer cada archivo justo antes de editarlo, haz cambios pequeños y no reformatees código ajeno.
- No agregues a git `Modelos 3D/`, `assets/` de la raíz, `.agent/`, `.claude/` ni las capturas de `docs/`.
- Al terminar, actualiza `CAMBIOS.md`, y este archivo si cambió una dependencia.
- **Carga la novedad.** Si el cambio lo nota un jugador (algo nuevo, un arreglo, un ajuste de balance o de imagen), agrégalo a `client/novedades.json`: es lo que el juego le muestra en la ventana de Novedades al entrar. Ver «Novedades para los jugadores» más abajo.
- Cierra el navegador y los servidores que hayas abierto.

## Novedades para los jugadores

`client/novedades.json` es la lista que muestra la ventana de Novedades del lobby (`client/js/ui/novedades.js`). El navegador guarda el `id` de la última entrada vista y la ventana se abre sola cuando hay una con `id` mayor.

- Entrada nueva: va **arriba**, con el `id` siguiente al más alto, `fecha` en `AAAA-MM-DD`, `titulo` corto y `cambios` (una frase por cambio).
- Escribe para el jugador: qué nota al jugar, sin nombres de archivos ni de funciones. Lo que no se nota jugando (herramientas, pruebas, documentación) no va.
- Si la entrada de arriba es de trabajo que aún no se ha subido a GitHub, agrega tu cambio a esa misma entrada sin cambiarle el `id`. Si ya se subió, crea una nueva: quien ya la vio no vuelve a ver una entrada con el mismo `id`.
- No edites a mano lo que guarda el navegador (`cocora.novedades.vista`). Prueba: `node --test test/novedades.test.js`.

## Comandos

| Para | Comando |
|---|---|
| Jugar (con gente, siempre este) | `npm start` (puerto 3000; otro con la variable `PORT`; si el puerto lo tiene un servidor viejo del juego, lo cierra y lo toma) |
| Revisar todo | `npm run check` (lint, tipos y pruebas; tarda varios minutos) |
| Una prueba | `node --test test/maleconMap.test.js` |
| Compilar Electron | `npm run dist:win` (la primera vez descarga de GitHub) |
| Capturas de los 20 personajes por postura | `node tools/capture_personajes.mjs capturas/personajes [--ids novia] [--poses sprint] [--calidad alta]` |
| Rehacer las fotos de carga y la portada | `node tools/capture_cargas.mjs [--mapas cocora] [--solo-splash] [--explorar capturas/cargas]` (usa la GPU, ~1 min; encuadres en `tools/cargas_vistas.mjs`) |
| Medir un `.glb` de personaje exportado de Blender | `node tools/blender/medir.mjs <archivo.glb> <id> --base <referencia.glb>` (Blender 4.5 no lee los `.glb` comprimidos: `tools/blender/convertir.mjs abrir`) |
| Medir las casas del Cocora por dentro | `node tools/medir_casas.mjs [--id finca_modular_v2] [--plano] [--json]` (cuartos, techos, puertas y qué queda corto; mínimos en `docs/CASAS_3D.md`) |
| Revisar el modelo por código de una casa sin hornearla | `node tools/revisar_casa.mjs <carpeta> [--piezas]` (medidas, puertas, ventanas y qué regla no cumple; solo carpetas con `src/model/houseBuilder.ts`) |
| Sacar imágenes de una casa desde el visor | `node tools/capturar_casas.mjs <carpeta> [--interior "sala:x,z>tx,tz"] [--dir capturas/casas]` (con `npm run visor:casas` abierto; interiores en el `vistas.json` de la carpeta) |

En la URL, `?debug` expone `window.__cocoro` y `?sinrecorte` apaga el recorte del Malecón para comparar FPS. En Práctica, `º` o `F2` abre la consola: `ir levadizo`, `carro tesla`.

En este equipo el Control inteligente de aplicaciones de Windows bloquea el armado de los instaladores `Setup.exe`. Las carpetas `win-unpacked` sí se generan y se pueden comprimir en zip.

## Cómo está organizado

- `shared/`: mapas, física, configuración y protocolo. Lo ejecutan el servidor **y** el cliente.
- `server/`: decide todo. `gameRoom.js` corre la partida y `server/room/*.js` son sus métodos, uno por tema.
- `client/js/`: `main.js` une todo, `net/` red y predicción, `player/` personaje y cámara, `world/` lo que se dibuja, `ui/` pantallas.
- `test/`: pruebas con `node:test`.

## Mapas

`generateMap(seed, mapId)` en `shared/map/mapRegistry.js` elige el generador. Los ids y el catálogo están en `shared/maps.js`: es el único sitio donde se agregan mapas.

Además de los dos de la tabla hay dos escenarios pequeños del modo Resurgimiento (`pueblo_atomico` y `carguero`, en `shared/map/scenarios/`). Usan las medidas del Cocora con su propia área (`map.playBounds`, `map.groundHalf`) y se detectan con `isScenarioMapId`. Se eligen en la sala para cualquier modo; como tienen techo y paredes invisibles, se empieza en tierra (`placeOnGround`), sin avión, vehículos ni paquetes aéreos.

| | Valle del Cocora (`cocora`) | Gran Malecón (`malecon_rio`) |
|---|---|---|
| Generador | `shared/mapGen.js` | `shared/map/maleconUnified.js`, que une tres sectores de `maleconMap.js` |
| Media anchura | 320 m | 880 m (`UNIFIED_WORLD_HALF`; con menos, el mapa girado pierde sus esquinas) |
| Nivel del agua | 12,4 m (`WATER_LEVEL`) | −1,38 m (`map.waterLevel`) |
| Tormenta | `STORM_PHASES` | `map.stormPhases` |

**Error que más se ha repetido:** usar una medida fija del Cocora en los dos mapas. Escribe siempre:

- `map.waterLevel ?? WATER_LEVEL`
- `map.worldHalf ?? WORLD_HALF`
- `isMaleconMapId(map.mapId)` para algo propio del Malecón

**Coordenadas del Malecón:** el mapa va girado 45°. Se trabaja con `cx` (a lo largo del río) y `cz` (del río hacia la ciudad): `cx = (x + z) / √2`, `cz = (−x + z) / √2`. Cada sector tiene su propio marco y `UNIFIED_SEGMENTS` lo corre a su lugar; el Sur va en espejo.

**Archivos generados:** no edites a mano los `*.data.js`; vuelve a correr su herramienta.

| Archivo en `shared/map/` | Herramienta |
|---|---|
| `maleconData.data.js` | `tools/import_malecon.mjs` |
| `maleconRailings.data.js` | `tools/maleconRailings.mjs` |
| `maleconExtraColliders.data.js` | `tools/maleconExtraColliders.mjs` |
| `skateparkHeights.data.js` | `tools/skateparkHeights.mjs` |
| `puentes3d.data.js` | `npm run puentes` |
| `scenarios/puebloAtomico.data.js` | `npm run escenarios` |
| `scenarios/carguero.data.js` | `npm run contenedores` |
| `scenarios/barco.data.js` | `npm run barco` |

## Si tocas esto, revisa esto otro

| Si cambias | También afecta | Prueba |
|---|---|---|
| `shared/physics/playerController.js` | Predicción del cliente (`net/prediction.js`), `reconcile.js`, bots y la Luna del Río. Un campo nuevo del estado va en `PREDICTION_CARRY_FIELDS`. Lo que el choque horizontal deja pasar como escalón (`slideStepsOver` en `collision.js`) es también apoyo para aterrizar en paracaídas | `swimming`, `vaultObstacles`, `cover`, `paracaidasCasas` |
| Botones del paso del jugador (`PLAYER_INPUT_BUTTONS` en `shared/config.js`) | Un botón nuevo necesita su bit en la máscara de `server/validation.js` (hoy `0x1ff`, nueve bits). `FIRE_HOLD` lo pone el cliente tras cada disparo de arma de fuego (`weapons.js` fija `sprintFireUntil`, `controller.js` lo pasa a cada paso) y corta el esprint en `stepPlayer`; en tercera persona el arma sube con `justFired` (`tpCarry.js`, `soldierAvatar.js`) | `dispararCorriendo`, `tpCarry` |
| `shared/physics/vault.js` | Etiquetas de colisión del mapa (`railing`, `tall_fence`), `tpVault.js`, gestos de primera persona y atropellos en `server/room/vehicles.js` | `vaultObstacles` |
| `shared/physics/cover.js` | Zona de impacto en `server/room/combat.js`, `coverPose.js`, la cámara y las instantáneas | `cover` |
| Origen del disparo (`shotOriginSlack` en `server/room/combat.js`) | El cliente va por delante del servidor por los pasos en cola (`INPUT_QUEUE_CATCHUP` y demás en `playerActions.js`) y el servidor solo acepta su origen dentro de un margen que crece con ese adelanto y la velocidad. Si el origen se descarta, la bala sale en paralelo y falla. Si cambias cuánto se guarda en la cola, la velocidad máxima o de dónde sale la bala en el cliente (`weapons.js`), revisa el margen | `origenDisparo`, `hitbox` |
| Balas en vuelo (`shared/bulletSim.js`, `server/room/bullets.js`) | Disparo en `combat.js` (`fireBullet`), avance en el tick (`updateBullets`), rebobinado (`lagCompensation.js`), perforación por la etiqueta del choque (`window`, `door`, `fence`, `balcony_rail`), puntería de los bots y `BULLET_IMPACT` en `main.js`. Una prueba que dispara lejos necesita `room.updateBullets(now)` | `bulletSim`, `hitbox` |
| Cuerpo a cuerpo (`shared/melee.js`, `server/room/melee.js`) | La cadena de tres golpes se aplica en `executeAuthoritativeShot` (`combat.js`) y viaja en `SHOT_FIRED` (`combo`). A puños es `weaponSkins.fists = MELEE_HANDS`, que no está en `WEAPON_VARIANTS`: quien lea esa apariencia debe contemplarlo (`createWeaponVariantMesh`, `hud.js`, `soldierAvatar.js`, `viewmodel.js`). Un arma blanca nueva necesita su `combo` en `fpMelee.js`. El arma lanzada vuela igual en servidor y cliente (`thrownBladeAt`, `world/thrownBlades.js`). El empuje del remate es velocidad sumada a `vx`/`vz` del golpeado: depende de la fricción del suelo de `stepPlayer` | `melee`, `fpMelee` |
| Bebidas (`shared/drinks.js`, `server/room/drinks.js`) | El daño lo cambia `drinkDamage` al comienzo de `damagePlayer` (`combat.js`): una fuente de daño nueva que no deba rebajarse va en su lista de excepciones. Se lleva una de cada una: `drinks` (lista de ids) en `PLAYER_PRIVATE_FIELDS`; cuál toma la `L` lo elige el cliente (`drinkSel`, tecla 6) y viaja en `C2S.PLAYER_DRINK` (`{ drink }`, saneado en `validation.js`); el efecto se avisa con `S2C.DRINK_USED` (HUD en `hud.js`, aro en `client/js/world/drinkAura.js`). En el botín son el tipo `drink` con `variant`; una bebida nueva necesita su entrada en `DRINKS` y, si trae otro `effect`, quien lo aplique. Cada sitio que reinicia el inventario (`lobby.js`, `teams.js`, `gunGame.js`) pone `p.drinks = []` | `bebidas` |
| Mochila y barra rápida (`client/js/ui/backpackModel.js`, `backpackPanel.js`, casillas `.q-slot` de `index.html`) | Solo cliente. La mochila es una rueda de ocho sectores (`buildWheel`): un objeto nuevo que se use (otro consumible, otro dron) va en su sector con su `detail` (qué hace, sacado de los datos compartidos) y su `action`, que ejecuta `onAction` en `main.js`; si se usa con una tecla, también en una casilla de la barra (`hud.js`). Una arrojadiza nueva necesita su nombre corto en `THROWABLE_SHORT` (`hud.js`). Un menú nuevo que suelte el ratón debe entrar en `canOpenBackpack` y la mochila ya está en la condición de `pointerlockchange` que abre la pausa (`main.js`) | `mochila`, `bebidas`, `ranurasArmas` |
| Paracaídas (`shared/loadout.js` `PARACHUTE_OPTIONS`, `client/js/player/parachuteBuilders.js`) | Todos están hechos por código, sin GLB. Cada id elegible necesita estar en `PARACHUTE_CLOTH_STYLES` o `PARACHUTE_FUN_STYLES` (`shared/map/openingStyles.js`) y tener su constructor en `parachuteBuilders.js`; el origen del modelo va en las manos del personaje colgado. El reparto automático y los paquetes aéreos usan solo los de tela. El servidor valida el id: tras añadir uno hay que reiniciarlo. Cómo lo lleva el personaje sale de `userData` del modelo (`grip`: una mano; `bike`: montado, con piezas `bikeSteer`, `bikeCrank`, `bikePedalL/R`, `bikeWheelF/R`; `sway`: grupos que se mecen) y lo aplica `soldierAvatar.js`: si renombras una pieza, cambia los dos | `paracaidasComicos`, `ventanasPuertasParacaidas`, `loadout` |
| Cuerpo colgado del paracaídas (`client/js/player/chuteSwing.js`) | Solo dibujo. `soldierAvatar.js` lo avanza con el estado aerodinámico (`stepAerodynamicFallPose`) y lo aplica en dos sitios: el tronco en `flight` (giro y corrimiento) y las piernas, el cuello y las manos en la postura «1c». Usa los mismos signos que `aero.bodyPitch` (+ cabeza adelante) y `aero.bankRoll` (+ inclinado a su derecha): si cambian allá, cambian aquí | `paracaidasVaiven`, `paracaidasComicos`, `soldierClips` |
| `shared/hitbox.js` | Impactos, puntería de bots y `aimDistance` del cliente. Un gesto nuevo necesita su postura; la cobertura baja usa `coverBodyDrop`. Caminando, la postura depende de la dirección de avance (`moveDirKey`: necesita `vx`, `vz` y `yaw` del jugador) | `hitbox`, `cover` |
| Escenarios pequeños (`shared/map/scenarios/`) | Inicio en tierra, zona (`scenarioStorm`), botín dentro de `playBounds` y muñecos de práctica. El techo y las paredes invisibles llevan el tag `bounds`: las armas del Halcón los cruzan (`skipScenarioBounds`, filtro `skip` de `raycastVoxels`); lo demás choca | `mapasPequenos`, `resurgence`, `drones` |
| Pueblo atómico (`shared/map/scenarios/puebloAtomico.js`, `puebloProps.js`) | Choques en `shared/`, dibujo aparte en `client/js/world/pueblo*.js`: un objeto nuevo va en los dos (cajas en `PUEBLO_PROP_BOXES`, forma en `MODELS`). El suelo lo dibuja `puebloGround.js` con las medidas de `PUEBLO_GROUND`, las mismas de `surfaceAtWorld` | `puebloAtomico` |
| Barco del Carguero (`shared/map/scenarios/ship.js`, `tools/bake_barco.mjs`) | Choques, puertas, vidrios y escaleras salen del modelo. Tiene pisos bajo la cubierta (`map.multiLevel`): para el suelo usa `getGroundHeightAt`, no `getTerrainHeightAt`. Bots: `map.navRamps` y `map.navAgent`. Dibujo en `client/js/world/shipModel.js` | `barcoPisos`, `carguero` |
| Contenedores del Carguero (`shared/map/containers.js`, sitios en `scenarios/cargueroStacks.js`) | Servidor (`server/room/containers.js`), dibujo (`client/js/world/containers.js`), trepar (`vault.js`) y Rapier (`moveBox` + `refresh` al moverlos). Si cambias las pilas, cada una de 3 necesita al lado una de 2, y esa una de 1 | `contenedores`, `carguero` |
| Medidas de los contenedores (`tools/bake_contenedores.mjs`) | La versión HD de prueba (`tools/bake_contenedores_hd.mjs`, `containersHd.js`, `?contenedores=hd`) toma de ahí medidas, atlas y geometría lejana: vuelve a correr las dos herramientas | `contenedoresHd`, `contenedores` |
| Resurgimiento o Carrera de armas (`teamMatch.kind` `'resurgence'` / `'gungame'`) | Comparten reaparición (`respawnParticipant`), `resetForTeamRound` y `applyTeamLoadout`; cada sitio que pregunta por `kind` en `teams.js`, `combat.js`, `gameRoom.js`, `drones.js` y `main.js` debe cubrir los dos. En Carrera de armas nadie tiene bando (`team: null`) | `resurgence`, `gunGame` |
| Mapa elegido (`setNextMapId`, `lobbyChosenMapId`) | Sala, navegación, `net.startGame` en `main.js` y Resurgimiento | `mapIdFlow`, `mapRegistry` |
| Fotos de carga (`client/assets/ui/carga/`, `splash*.jpg`) | `PHOTOS_PER_MAP` en `ui/mapLoading.js`; un mapa nuevo en `MAP_IDS` necesita sus 10 fotos; las tres portadas se piden en `index.html` y `style.css`. Cambios grandes en un mapa dejan sus fotos viejas | `fotosCarga` |
| Acción nueva del jugador | Si un abatido no puede hacerla, agrégala a `BLOCKED_WHILE_DOWNED` en `server/connections.js` | `downed` |
| Drones (`shared/drones.js`, `server/room/drones.js`, `client/js/player/droneControl.js`) | Se usan en todos los modos y mapas: regalos del árbol de Navidad en el Cocora y `spawnDroneGifts` (`loot.js`) en los demás. La torreta .50 (`HALCON_GUN`) usa las balas con vuelo (`fireBullet`, `throughBounds`) y sale en `SHOT_FIRED` con `droneId` (`droneGunShot` en `main.js`). La mira del Halcón es un punto del suelo del servidor (`aimX`, `aimZ`, `lock`); el cliente solo la mueve y pide fijar. Un campo nuevo del dron va en `DRONE_HOT_FIELDS` o `DRONE_COLD_FIELDS` (`snapshotCodec.js`) y, si es caliente, en `DRONE_COLUMNS` (`snapshotBinary.js`) y en `droneFrom` | `drones`, `droneHandoff`, `snapshotCodec`, `resurgence` |
| Cuentas (`server/accounts.js`, `datos/cuentas.db`) | Entrada a la sala y fin de partida en `server/connections.js` (`openAccount`, `room.onGameOver`), `client/js/net/account.js`, `onAccount` en `main.js` y la copia del navegador (`playerStats.js`). Un dato nuevo por jugador va en la columna JSON y, si viene del navegador, en `sanitizeImport`; para que viaje al recuperar la cuenta con su código, también en `sendAccount` y en `onAccount` (rama `recovered`). Panel en `client/js/ui/accountPanel.js`. Un modo nuevo que termine sin `announceGameOver` no suma estadísticas | `cuentas`, `connections` |
| `shared/protocol.js` | `server/validation.js` (limpieza y límite), `server/connections.js` y `client/js/net/network.js` | `gameRoom` |
| Datos por jugador en la instantánea | `shared/snapshotCodec.js`, `shared/snapshotBinary.js`, `network.js` | `snapshotCodec` |
| Vida, cargador, chaleco y escudo de otro jugador (`PLAYER_NEAR_FIELDS`) | No van en el `world_tick`: cada jugador recibe en `S2C.NEAR_STATE` solo los de quien ve de cerca (`seesVitals` y `nearStateOf` en `server/gameRoom.js`; radio `NEAR_STATE_RADIUS`, mayor que la placa del rival en `animLod.js`). Un aviso a toda la sala que lleve la vida de alguien va por `emitHidingVitals`. En el cliente, `hp`, `mag` y `armor` de un jugador lejano llegan sin valor, y `shield` solo dice si lo lleva | `vidaCercana`, `snapshotCodec` |
| Forma o colisión del Malecón | Se dibuja en `client/js/world/malecon*.js` y choca en `shared/map/malecon*.js`: cambia los dos. También la malla de los bots | `maleconMap`, `botsMalecon` |
| `maleconSouthLayout.js` | Suelo, agua y choques de la Zona Sur, y su dibujo (`maleconSouth*.js`) | `maleconMap` |
| Caños de la Zona Sur | La orilla sale de `southCanalBanks` y llega hasta `SOUTH_CANAL_WEST_END`, pasado el límite del mapa: la usan el agua, el suelo, los árboles y el monte de afuera (`maleconBoundary.js`) | `maleconMap`, `botsMalecon` |
| `maleconRiverWall.js` | Muro dibujado, salida del río y bots (`riverLedgeExit`) | `maleconRiverWall`, `botsMalecon` |
| Árboles del Malecón | Se ocultan con `maleconTreeHidden` en servidor y cliente. Ocultarlos solo en el cliente deja un tronco invisible | `maleconLinkRoadTrees`, `fruitTrees` |
| Puente levadizo | Estado en `maleconSouthLayout.js` (`commandBascule`), choque en `maleconMovingColliders.js`, dibujo en `maleconBasculeGlb.js` | `maleconAttractions`, `maleconMap` |
| Luna del Río | `shared/map/ferrisRide.js` (medidas y recorrido), `server/room/interactables.js`, `main.js` y `maleconLoader.js`. Si cambia el tamaño de la cabina, cambian los límites y el asiento | `maleconAttractions` |
| Detalle de los soldados remotos (`client/js/player/animLod.js`, `avatarLod.js`, `avatarMatrices.js`) | Lo aplica `updateInterpolation` de `net/network.js` en dos sitios: la bodega del avión y el resto. Además de la distancia cuenta el puesto por cercanía entre los que se ven («Multitud»: desde el 10 se animan a saltos y desde el 12 van sin sombra y con la malla de nivel 1); con 8 bots no actúa. `avatarMatrices.js` debe dar los mismos números que three: compara con `AVATAR_BENCH_COMPARAR` de `tools/perf/avatar_bench.mjs` (los estados «cada 4» cambian de fase si se toca el turno `animSlot`). Para medir con muchos: `MAX_BOTS=49` en el servidor y `GAME_PERF_BOT_COUNT=49 GAME_PERF_PROFILE=1 node tools/perf/game_perf.mjs` | `animLod`, `avatarMatrices`, `avatarCulling`, `emoteCull` |
| Cada cuánto se rehace el mapa de sombras (`shadowEvery` en `core/quality.js` y `core/perfRelief.js`) | Lo que viaja con la cámara (avión, vehículos) deja la sombra atrás si el mapa espera: `shadowRedrawDue` lo rehace al avanzar 0,5 m. Un estado nuevo en que al jugador lo lleve algo rápido va en esa condición de `main.js` | `perfRelief` |
| `client/js/player/soldierAvatar.js` | Lo usan nado, saltos, cobertura, vehículos y los 20 personajes | `soldierClips`, `parkourClips`, `swimAnim` |
| GLB de las armas nuevas (`tools/import_cc0_weapon.mjs --split`) | Los nombres de las piezas (`magazine`, `barrels`, `forend`, `slide`, `bolt`, `charging_handle`) los buscan `magazinePart.js`, `actionParts.js` y `MOVING_PARTS` de `tpWeaponMerge.js`. Al reimportar, vuelve a correr `tools/weapon_metal_from_color.mjs` (y `tools/sawed_off_barrels.mjs` en la recortada) | `actionParts`, `tpWeaponMerge`, `armasNuevas` |
| Locomoción en 8 direcciones, de pie y agachado (`soldier_loco8.anim.glb`, `loco8.data.js`, `tools/build_mixamo_loco.mjs`) | Mezcla polar del grafo (`soldierAnimGraph.js`), `LOCO8_GAIT`, `LOCO8_SCALE`, las costuras (`LOCO8_SEAMS`) y los clips que se saltan (`LOCO8_CROUCH_SKIP`) en `soldierClips.js`, el balanceo del arma y el giro de piernas de `soldierAvatar.js`. Los clips mueven la cabeza y el tronco según la dirección: tras cambiarlos, vuelve a correr `node tools/build_hitbox_loco8.mjs` (zonas de impacto del servidor, `shared/hitboxLoco8.data.js`) y `node tools/medir_patinaje.mjs`. Los dos `.data.js` son generados. Sin el archivo: `soldier_loco.anim.glb` (`LOCO_GAITS.ual`) y luego los clips de antes | `patinaje`, `hitbox`, `soldierClips`, `skinStretch` |
| Muertes según el tiro (`deathNodeFor` en `soldierClips.js`, clips `mx_death_*`) | El origen del golpe llega en `PLAYER_DAMAGED` (`from`, `isHeadshot`); `network.js` y `main.js` lo pasan al avatar (`setDeathHit`). Cada caída es un nodo del grafo y el clip elegido sigue siendo `dead` para el resto del avatar. La de la izquierda es el espejo de la derecha (`mirrorClip`) | `muertes`, `soldierClips` |
| Clips de nado de tercera persona (crol y flotar) o `SWIM_CONFIG.floatDepth` | El nado de primera persona copia su ritmo (`SWIM_STROKE_S`, `SWIM_SCULL_S` en `fpSwim.js`) y la vista va cerca de la cabeza del cuerpo (`swimEyeHeight` en `camera.js`). La espuma del río flota 9 cm sobre el agua: con los ojos a menos de 25 cm queda a ras de la vista | `nadoIgual`, `swimAnim` |
| Salto en tercera persona (`client/js/player/jumpPhases.js`) | Despegue y nodo `air` del grafo (`soldierAnimGraph.js`), elección en `soldierClips.js` y hundimiento al aterrizar en `soldierAvatar.js` (`applyLandingDip`). La pose del aire sale de la velocidad vertical (`airControl.vy`): si cambia `jumpVelocity` o `gravity`, revisa las anclas `AIR_ANCHORS` | `saltoFases`, `soldierClips`, `parkourClips` |
| `client/js/player/tpSmoke.js` o los tiempos del gesto del porro | Clip `emote_fumar`, `shared/emotes.js` (`drags`, `exhales`), `smokeFx.js` y la boca medida de los 20 cuerpos | `emotePorro`, `emoteCull` |
| Personaje nuevo (`.glb`) o `client/js/player/rigProfile.js` | Se añade en `characterModels.js` y basta: `rigProfile.js` resuelve huesos, dedos y pose, y `clipRetarget.js` adapta los clips y ancla la cadera | `rigProfile`, `clipRetarget` |
| Escala o empuñadura de un personaje (`bodyScale` y `calibrateHandMount` en `soldierAvatar.js`, `rigRegistry.js`, `palmMeasure.js`) | La escala mide hasta `head_end` (1,744 m en los 20), no la caja con sombrero. Las excepciones por skin van en `rigRegistry.js`. Las herramientas de medida cargan los 20 cuerpos (`tools/lib/avatarNode.mjs`) | `rigRegistry`, `skinStretch` |
| Pesos de la piel de un personaje (`tools/fix_skin_weights.mjs`, `tools/close_skin_seams.mjs`) | Cortar entre brazo y tronco o entre muslos evita láminas estiradas pero abre huecos al animar (se ve el fondo); cerrarlos estira algo la axila. Si cierras las costuras de un cuerpo, apaga sus cortes en `REPAIR_OPTIONS` y baja su valor en `PENDING`. Si cerrarlas estira demasiado (brazo pegado al costado en un tramo largo), el cuerpo va de dos caras: `OPEN_SEAMS` en `tools/ajustes_skins_p2.mjs`, que si no lo vuelve a una cara | `skinSeams`, `skinStretch` |
| IA de la fauna (`server/room/wildlife.js`, `WILDLIFE_TYPES` en `shared/config.js`) | El ruido entra por `wildlifeHearNoise`, que llaman el disparo (`combat.js`) y la explosión (`explosives.js`): un arma o explosivo nuevo que haga ruido debe llamarlo. Una postura nueva (`pose`) necesita su clip en `CLIP_FOR_POSE` (`client/js/world/wildlife.js`); una especie nueva, su modelo en `GLB_FAUNA` y su texto en `killfeed.js` y `deathSummary.js` | `faunaReacciones` |
| Fauna con huesos (`client/assets/models/wildlife/*_rig.glb`, `tools/meshy_fauna.mjs`, `tools/build_fauna.mjs`) | `wildlife.js` busca los clips por nombre (`walk`, `run`, `idle`, `attack`, `graze`, `rest`) y mide la zancada con un hueso `frontToe*` o `frontFoot*`. `cocoraAssets.js` copia con huesos lo que traiga `SkinnedMesh`. El modelo debe mirar a +Z | `quadrupedRig` |
| `client/js/player/camera.js` | Todas las posturas, vehículos, cobertura y nado | `vistasCamara` |
| Árboles de rayos de la cámara (`client/js/world/raycastAccel.js`, `scheduleBoundsTrees` en `terrain.js`) | Se arman en un trabajador: el archivo `src/workers/generateMeshBVH.bundled.worker.js` de three-mesh-bvh, que `server/index.js` sirve en `/vendor/three-mesh-bvh-workers` y `electron-builder.servidor.json` copia al instalador. Si no carga, vuelve al armado en ratos libres. Al subir de versión three-mesh-bvh, el trabajador y `MeshBVH.deserialize` de la página deben ser de la misma versión. Mientras el árbol viene en camino, quien mueva vértices llama a `refitBoundsTree` como siempre | `raycastAccel`, `vistasCamara` |
| Destino del dibujo de la escena (`SceneUpscaler.usesTarget` en `client/js/core/upscaler.js`) | El precalentado de shaders (`warmUpGpu` en `core/quality.js`) compila cada programa para ese destino: lienzo (sRGB) o textura del reescalado (lineal) son variantes distintas. Si algo hace que `render` dibuje en otro, o lo cambia en plena partida, la GPU compila de golpe la otra variante de todos los programas (congelado de varios segundos). Un pase nuevo a pantalla completa va en `extraScenes` con su `target` (`postFx.warmScenes()`). Para ver qué se compiló tarde: `window.__boot.programsFirstFrame` | `upscaler`, `movilCalidad`, `gpuWarmUp`, `postFx` |
| Horneado de las casas (`tools/bake_casas_3d.mjs`) | Cierra las rendijas entre cajas del mismo material (`casa.json` `juntas`) y comprime cada casa con una sola rejilla (`quantizationVolume: 'scene'`): con una por pieza vuelven las rendijas de décimas de milímetro. Cada `npm run casas` rehace las cinco casas y la colisión; `finca_destructible` no sale idéntica dos veces | `medirCasas`, `eraCollisionProxy`, `mapFingerprint` |
| Parcelas de café (`shared/map/coffeePlots.js`) | `buildProps` (`shared/map/props.js`) quita lo que el reparto de naturaleza deja dentro: se apoya en que cada sitio reserva con `exclusion.register` antes de agregar sus choques, así que un objeto nuevo debe hacerlo en ese orden. El dibujo (surcos, hileras y pasto) sale del mismo rectángulo en `client/js/world/coffeePlots.js`, `foliage.js` y `groundCover.js`. Mover o agrandar una parcela cambia la huella del mapa | `cultivosLibres`, `mapFingerprint` |
| Pueblo de Salento (`shared/map/salentoTown.js`) | El trazado lo usan `buildings.js` (nivela, empiedra y reserva el terreno, antes de las edificaciones de época y los árboles), `destructibleHouses.js` (levanta las casas en sus lotes) y `terrain.js` (el sendero al Caserío arranca al final de la calle). Las casas solo giran por cuartos de vuelta: la calle va a lo largo de x. Cambiar una casa de `SALENTO_TOWN`, o el ancho de una casa que esté ahí, corre los lotes siguientes. Los edificios de pueblo (`TOWN_BUILDINGS`: traen andén) van sin retiro y pegados entre sí salvo que haya un `'callejon'` en la fila, y solo salen en la calle: el reparto de casas por el valle los excluye. Un edificio de pueblo nuevo va en `TOWN_BUILDINGS`, en `HOUSE_GIFTS` y, si es grande, en `HOUSE_CHESTS` y `HOUSE_CHEST_LOOT`. Las fincas de la calle llevan un andén que no está en su modelo: lo define `salentoTownSidewalks`, choca desde `destructibleHouses.js` (caja `town_sidewalk`, hasta la base de cada casa) y lo dibuja `client/js/world/townSidewalks.js`, que repite las texturas del andén de los modelos `pueblo-…`: si cambia el adoquín allá, cambia aquí | `puebloSalento`, `edificiosPueblo`, `fincasDestructibles`, `paracaidasCasas`, `mapFingerprint` |
| Puertas y ventanas de las casas (`shared/map/destructibleHouses.js`) | El estado con que empiezan la partida lo pone `applyHouseOpenings` (`server/room/interactables.js`) según la hora y la semilla; el cliente lo recibe en `doors`. De noche solo abre contraventanas de las casas con la luz prendida (`litHouseIds`, `HOUSE_NIGHT_LIGHTS`): el cliente saca las mismas casas de `map.seed` y les cuelga el bombillo (`buildHouseNightLights`), así que la semilla de la sala y la del mapa deben ser la misma. Cada ventana lleva un colisionador `sill` con su `windowId`: es lo que activa el salto por ventana de `shared/physics/vault.js`, que no cruza con las contraventanas cerradas y trepa los alféizares de hasta `SILL_CLIMB_MAX`. Quien recorra `cell.colliders` de una casa encuentra también esos `sill` | `puertasDiaNoche`, `casasEncendidas`, `vaultObstacles`, `fincasDestructibles` |
| Arbolito y regalo de cada casa (`h.tree`, `h.treeGift` en `shared/map/destructibleHouses.js`) | El regalo lo crea `spawnHouseTreeGifts` (`server/room/loot.js`, contenido por casa en `HOUSE_GIFTS`: una casa nueva sin entrada usa el de por defecto) y el arbolito lo dibuja `client/js/world/miniTree.js` con `MINI_TREE_HEIGHT`. El tamaño del regalo viaja en `item.scale` (`giftBatch.js`, `loot.js`). `tools/medir_casas.mjs` salta la etiqueta `house_tree` | `arbolitosCasas`, `regalos`, `giftBatch` |
| Cofres de más de los edificios grandes (`HOUSE_CHESTS` y `h.chests` en `shared/map/destructibleHouses.js`) | Los sitios los elige el mapa (`pickChestSpots`: piso de adentro, bajo techo, entre paredes, lejos del arbolito y entre sí) y los llena `spawnHouseTreeGifts` con `HOUSE_CHEST_LOOT` (`server/room/loot.js`), marcados `houseChest`. Si cambias cuántos trae una casa, cambia sus recetas. `isEnclosed` decide qué es un cuarto: tocarlo mueve arbolitos y cofres de todas las casas | `edificiosPueblo`, `arbolitosCasas`, `mapFingerprint` |
| Ventana sin vidrio (pieza `vano_<nombre>` del modelo, opción del horneado en `tools/bake_casas_3d.mjs`) | Sale en `windows` de `casas3d.data.js` con −1 contraventanas: `destructibleHouses.js` le pone solo el `sill` (sin `windowId`) y no crea vidrio ni hojas. Quien recorra `type.windows` debe contemplar el −1 (`w[6] < 0`); `vault.js` salta ese alféizar como un muro bajo | `edificiosPueblo`, `fincasDestructibles`, `puertasDiaNoche` |
| Alto de una casa (`casa.json` `alto`) | El piso escalado no puede cruzar un nivel de 15 cm de la rejilla de colisión (`yStep`): la colisión sube el piso al nivel siguiente y el personaje queda flotando, con un escalón en la puerta. Sube también los antepechos (el salto por ventana acepta hasta 1,38 m) y empina las escaleras | `medirCasas`, `fincasDestructibles`, `helicopterController` |
| Ancho de una casa (`casa.json` `ancho`, `npm run casas`) | La puerta más ancha no puede pasar de 2,5 m: una puerta doble es una sola hoja estirada (`doorBatch.js`) y el derribo con su jamba (`server/room/interactables.js`) cuenta con ese límite. Cambia la huella del mapa (`UPDATE_MAP_GOLDEN=1`) y por dónde entra un paracaídas. Mide el resultado con `node tools/medir_casas.mjs` | `fincasDestructibles`, `paracaidasCasas`, `mapFingerprint`, `medirCasas` |
| Casas destructibles (`shared/map/destructibleHouses.js`) | La base (piso y zócalo) no se destruye: la colisión se corta en `dhBaseTopCollision` y la malla del cliente en `dhBaseTop` (`client/js/world/destructibleHouses.js`); si cambias una altura, revisa la otra. Los trozos de la malla se deshacen al caer y solo quedan cascotes | `fincasDestructibles`, `mapFingerprint` |
| Puentes del Cocora (`npm run puentes`, opción `paso` en `tools/bake_casas_3d.mjs`) | Ancho, choques y tierra salen de `puentes3d.data.js`. Un vehículo más ancho que el Hummer necesita más `paso`. El camino de entrada se reserva al comienzo de `shared/map/props.js` | `puentesCarros`, `puentesDestructibles` |
| `shared/vehicles.js` | Física, altura de los ojos, asientos, `vehicleCabins.js` y `vehicleModels.js` | `civilVehicles`, `vehicleModels` |
| Hojas de los árboles de selva y niebla (`tools/build_jungle_leaves.mjs`) | Su versión lejana la arma `client/js/world/treeCrown.js`, que reconoce las tarjetas por el atlas (v > 0,5) y por sus 12 índices. `thinGeometry` solo borra las hojas: no lo uses con ellos | `copasLejanas` |
| Objetos repetidos en el Malecón (`InstancedMesh`) | `maleconCulling.js` e `instanceCulling.js` deciden cuáles se dibujan | `maleconCulling` |
| `server/nav/*` | La llave es mapa y semilla. La malla del Malecón tarda unos 34 s; mientras tanto los bots esquivan sin ella | `botsMalecon` |
| Inicio de partida o cambio de mapa | `lobby.js` (`beginMatchMap`), `mapLoad.js`, `buildMatchMap` en `main.js` y `resetMatchInteractState` | `cargaMapa`, `mapasSeparados` |
| Armado del mapa por pasos (`buildFromSeedAsync` en `client/js/world/world.js`, generadores `…Steps` de `shared/map/`) | Cede con `createSlicer` y `yieldForPaint` (`client/js/core/yieldToMain.js`), no con `scheduler.yield()`: encadenado, ese no deja pintar ni correr temporizadores. Un paso largo nuevo va como generador que cede por dentro. Las búsquedas dentro de las casas consultan `areaColliders` (`destructibleHouses.js`), que se arma después de levantar la casa: un choque agregado más tarde no lo ven | `armadoPorTramos`, `cargaMapa`, `mapFingerprint` |

Cada prueba es `test/<nombre>.test.js`.

## Cosas que no se ven a simple vista

- Las estadísticas del menú las manda el servidor (cuenta en `datos/cuentas.db`); lo del `localStorage` es una copia que se pisa al entrar. `datos/` no va a git y no se borra: son los datos de los jugadores. Para probar sin tocarla, arranca con `DATA_DIR` a otra carpeta.
- Si alguien reporta un cierre, un congelamiento o un error, mira primero `logs/errores-AAAA-MM-DD.log`: los navegadores de los jugadores avisan ahí (`client/js/core/errorLog.js`, `server/clientErrors.js`). El aviso «CONGELADO» trae debajo qué funciones tuvieron parado el juego (`client/js/core/freezeProbe.js`; necesita la cabecera `Document-Policy: js-profiling` que manda `server/staticFiles.js` con la página). Los navegadores de prueba de los chats escriben en el mismo archivo (suelen llamarse `Arriero_NNN` o «sin nombre»): no los cuentes como jugadores.
- Si alguien reporta que un rival «se pega y luego se lanza», mira `logs/tirones-AAAA-MM-DD.log`: una línea por cada vez que a un jugador se le atascaron los pasos y el servidor lo puso al día, y un resumen por partida (`server/inputStalls.js`, prueba `tirones`).
- `npm run dev` usa `node --watch`: reinicia el servidor al cambiar un archivo de `server/` o `shared/` y, en Windows, a veces con solo abrirlo. Saca a todos de la partida. Antes de editar o leer esas carpetas, mira si hay alguien jugando en ese servidor.
- El puerto 3000 es de quien juega. `npm start` desde una terminal cierra otro servidor del juego que lo ocupe y lo toma (`server/portTakeover.js`); sin terminal no lo hace. Para probar, arranca en otro puerto (`PORT=3100`) y no pongas `TOMAR_PUERTO=1`.
- `npm start` carga `shared/` una sola vez, pero a los navegadores les entrega el archivo que haya en el disco. Si cambias `shared/` (sobre todo `snapshotBinary.js`, `snapshotCodec.js` o `protocol.js`) con el servidor abierto, quien entre después falla al leer la instantánea hasta que se reinicie. El servidor lo avisa en la consola y en `/health` (`staleCode`, `watchSharedCode` en `server/buildId.js`).
- El servidor manda. Si algo solo se cambia en el cliente, al jugador lo devuelve a su sitio.
- Lo que se mueve (puente, rueda, carrusel, parque) sale del reloj de atracciones compartido, no de un reloj del cliente.
- El pasajero de la Luna del Río se guarda en el marco de la cabina. Moverlo en coordenadas del mundo trae de vuelta el temblor.
- El interior de los carros civiles solo se muestra en primera persona (`setInteriorView`). Si se muestra siempre, la carrocería se ve deformada.
- Con el navegador oculto el juego baja a 1–6 FPS y el servidor corrige al jugador. No saques conclusiones de movimiento así.
- Dos superficies planas a menos de ~4 cm una de otra parpadean vistas desde lejos. Sepáralas más o usa `polygonOffset`. El plano cercano de la cámara cambia con la altura (`client/js/core/nearPlane.js`): no lo fijes en otra parte.
- Al generar texturas en un `canvas`, no apliques desenfoque por cada punto: eso llevó la carga del mapa a más de 50 s.
- Las pruebas `viewmodelBuildQueue`, `viewmodelVisible` y `botsMalecon` a veces fallan con el equipo cargado. Córrelas solas antes de darlas por rotas.

## Detalle por tema

- [docs/ATRACCIONES_MALECON.md](docs/ATRACCIONES_MALECON.md): puente levadizo, Luna del Río y carrusel.
- [docs/ANIMACIONES_NADO.md](docs/ANIMACIONES_NADO.md): nado, cobertura y saltos.
- [docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md](docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md): paquete de animaciones de Meshy.
- [docs/CASAS_3D.md](docs/CASAS_3D.md): agregar casas, puentes y regalos.
- [docs/AUDITORIA_NIVEL_FORTNITE.md](docs/AUDITORIA_NIVEL_FORTNITE.md): qué falta en movimiento, animación y gráficos frente a Fortnite, y el orden de trabajo.

Las listas de "Pendientes" de esos documentos pueden estar viejas. La lista vigente es la de `CAMBIOS.md`.
