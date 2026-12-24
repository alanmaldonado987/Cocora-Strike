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
- No agregues a git `Modelos 3D/`, `assets/` de la raíz, `.agent/`, `.claude/launch.json`, `.claude/settings.local.json` ni las capturas de `docs/`. Las skills de `.claude/skills/` sí van.
- Al terminar, actualiza `CAMBIOS.md`, y este archivo si cambió una dependencia.
- Cierra el navegador y los servidores que hayas abierto.
- Usa las skills del proyecto (`.claude/skills/`): `cocora-desarrollo` antes de cambiar código, y `cocora-arquitectura`, `cocora-dependencias`, `cocora-pruebas`, `cocora-rust-paridad` o `cocora-assets-3d` según el tema. Si cambias una convención, actualiza su skill.

## Comandos

| Para | Comando |
|---|---|
| Jugar (con gente, siempre este) | `npm start` (puerto 3000; otro con la variable `PORT`) |
| Revisar todo | `npm run check` (lint, tipos y pruebas; tarda varios minutos) |
| Una prueba | `node --test test/maleconMap.test.js` |
| Compilar Electron | `npm run dist:win` (la primera vez descarga de GitHub) |
| Pruebas de Rust (migración del servidor) | `cargo test --manifest-path rust/Cargo.toml` |
| Repetir una grabación en el WASM (y en Rust nativo) | `npm run repetir:rust -- recordings/<archivo>.cocorarec.gz --nativo` (pide `npm run wasm`, y `cargo` para `--nativo`) |
| Buscar qué cambió en una grabación que no se repite igual | `npm run repetir -- <archivo> --traza <tick>` (escribe el estado de ese tick junto a la grabación) |
| Repetir una grabación de Resurgimiento en la sala de Rust | `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml` y `rust/target/release/repetir <archivo> [--traza <tick>] [--avisos <archivo>]` (0: igual; 1: difiere; 2: usa algo que esa sala aún no juega) |
| Servidor en Rust (solo Resurgimiento, en los dos escenarios; aún no reemplaza a `npm start`) | `cargo build --release -p cocora-server --manifest-path rust/Cargo.toml` y `rust/target/release/cocora-server` (puerto 3001 y solo este equipo; otros con `PORT` y `HOST`; `COCORA_GRABAR=1` graba para `npm run repetir`; los errores van a `logs/`, como en Node) |
| Probar el servidor en Rust | `node --test test/rustSocket.test.js test/rustServidor.test.js test/rustServidorHttp.test.js test/rustServidorRegistro.test.js test/rustServidorPartidas.test.js` (se saltan sin el binario). Con dos navegadores: `npm run test:e2e` con `E2E_SERVIDOR=rust` |
| Comparar lo que cuesta cada servidor | `node tools/rust/medirServidor.mjs rust` y luego `node` (uno a la vez, ~1 min; `--mapa carguero`, `--personas 24`; con `--red-mala`, la mitad juega con retardo y pausas) |
| Una hora de partidas seguidas en el servidor de Rust | `node tools/rust/cargaServidor.mjs` (mira la memoria, los ticks y las reconexiones; graba en `recordings/`) |
| Revisar los informes `MEDIDA` de la sesión en la LAN | `npm run informes -- logs/errores-AAAA-MM-DD.log --personas 7` (o `--fps "nombre"`; opciones en `tools/replay/readReports.mjs`) |
| Núcleo de Rust como WASM | `npm run wasm` (genera `shared/wasm/`, que no va a git; lo usa `test/cocoraWasm.test.js`) |
| Capturas de los 20 personajes por postura | `node tools/capture_personajes.mjs capturas/personajes [--ids novia] [--poses sprint] [--calidad alta]` |
| Rehacer las fotos de carga y la portada | `node tools/capture_cargas.mjs [--mapas cocora] [--solo-splash] [--explorar capturas/cargas]` (usa la GPU, ~1 min; encuadres en `tools/cargas_vistas.mjs`) |
| Medir un `.glb` de personaje exportado de Blender | `node tools/blender/medir.mjs <archivo.glb> <id> --base <referencia.glb>` (Blender 4.5 no lee los `.glb` comprimidos: `tools/blender/convertir.mjs abrir`) |

En la URL, `?debug` expone `window.__cocoro` y `?sinrecorte` apaga el recorte del Malecón para comparar FPS. `?simwasm` predice el movimiento con el WASM (`npm run wasm` antes) y `?simwasm=sombra` predice en JS y compara cada paso; con `?debug`, las cuentas salen en `__cocoro.simWasm()`. `?protowasm` lee las tablas binarias del `world_tick` con el WASM y `?protowasm=sombra` compara con JS; con `?debug`, `__cocoro.protoWasm()`. Con `?simwasm` o `?protowasm`, cada persona deja en `logs/` una línea `MEDIDA` por tramo jugado, si jugó 60 s o más o si hubo fallas o diferencias ([docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md)). En Práctica, `º` o `F2` abre la consola: `ir levadizo`, `carro tesla`.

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
| Media anchura | 320 m | 700 m |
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
| `scenarios/puebloAtomico.data.js` | `npm run escenarios` |
| `scenarios/carguero.data.js` | `npm run contenedores` |
| `scenarios/barco.data.js` | `npm run barco` |

## Si tocas esto, revisa esto otro

| Si cambias | También afecta | Prueba |
|---|---|---|
| `shared/physics/playerController.js` | Predicción del cliente (`net/prediction.js`), `reconcile.js`, bots y la Luna del Río. Un campo nuevo del estado va en `PREDICTION_CARRY_FIELDS`, y en el puerto de Rust (fila «Movimiento en Rust»), también en `rust/cocora-sim/src/puente.rs` | `swimming`, `vaultObstacles`, `cover` y las de `rust/` |
| `shared/physics/vault.js` | Etiquetas de colisión del mapa (`railing`, `tall_fence`), `tpVault.js`, gestos de primera persona y atropellos en `server/room/vehicles.js` | `vaultObstacles` |
| `shared/physics/cover.js` | Zona de impacto en `server/room/combat.js`, `coverPose.js`, la cámara y las instantáneas | `cover` |
| Balas en vuelo (`shared/bulletSim.js`, `server/room/bullets.js`) | Disparo en `combat.js` (`fireBullet`), avance en el tick (`updateBullets`), rebobinado (`lagCompensation.js`), perforación por la etiqueta del choque (`window`, `door`, `fence`, `balcony_rail`), puntería de los bots y `BULLET_IMPACT` en `main.js`. Una prueba que dispara lejos necesita `room.updateBullets(now)` | `bulletSim`, `hitbox` |
| `shared/hitbox.js` | Impactos, puntería de bots y `aimDistance` del cliente. Un gesto nuevo necesita su postura; la cobertura baja usa `coverBodyDrop` | `hitbox`, `cover` |
| Escenarios pequeños (`shared/map/scenarios/`) | Inicio en tierra, zona (`scenarioStorm`), botín dentro de `playBounds` y muñecos de práctica | `mapasPequenos`, `resurgence` |
| Pueblo atómico (`shared/map/scenarios/puebloAtomico.js`, `puebloProps.js`) | Choques en `shared/`, dibujo aparte en `client/js/world/pueblo*.js`: un objeto nuevo va en los dos (cajas en `PUEBLO_PROP_BOXES`, forma en `MODELS`). El suelo lo dibuja `puebloGround.js` con las medidas de `PUEBLO_GROUND`, las mismas de `surfaceAtWorld` | `puebloAtomico` |
| Barco del Carguero (`shared/map/scenarios/ship.js`, `tools/bake_barco.mjs`) | Choques, puertas, vidrios y escaleras salen del modelo. Tiene pisos bajo la cubierta (`map.multiLevel`): para el suelo usa `getGroundHeightAt`, no `getTerrainHeightAt`. Bots: `map.navRamps` y `map.navAgent`. Dibujo en `client/js/world/shipModel.js` | `barcoPisos`, `carguero` |
| Contenedores del Carguero (`shared/map/containers.js`, sitios en `scenarios/cargueroStacks.js`) | Servidor (`server/room/containers.js`), dibujo (`client/js/world/containers.js`), trepar (`vault.js`) y Rapier (`moveBox` + `refresh` al moverlos). Si cambias las pilas, cada una de 3 necesita al lado una de 2, y esa una de 1 | `contenedores`, `carguero` |
| Resurgimiento o Carrera de armas (`teamMatch.kind` `'resurgence'` / `'gungame'`) | Comparten reaparición (`respawnParticipant`), `resetForTeamRound` y `applyTeamLoadout`; cada sitio que pregunta por `kind` en `teams.js`, `combat.js`, `gameRoom.js`, `drones.js` y `main.js` debe cubrir los dos. En Carrera de armas nadie tiene bando (`team: null`) | `resurgence`, `gunGame` |
| Mapa elegido (`setNextMapId`, `lobbyChosenMapId`) | Sala, navegación, `net.startGame` en `main.js` y Resurgimiento | `mapIdFlow`, `mapRegistry` |
| Fotos de carga (`client/assets/ui/carga/`, `splash*.jpg`) | `PHOTOS_PER_MAP` en `ui/mapLoading.js`; un mapa nuevo en `MAP_IDS` necesita sus 10 fotos; las tres portadas se piden en `index.html` y `style.css`. Cambios grandes en un mapa dejan sus fotos viejas | `fotosCarga` |
| Acción nueva del jugador | Si un abatido no puede hacerla, agrégala a `BLOCKED_WHILE_DOWNED` en `server/connections.js` | `downed` |
| `shared/protocol.js` | `server/validation.js` (limpieza y límite), `server/connections.js` y `client/js/net/network.js` | `gameRoom` |
| Datos por jugador en la instantánea | `shared/snapshotCodec.js`, `shared/snapshotBinary.js`, `network.js` | `snapshotCodec` |
| Forma o colisión del Malecón | Se dibuja en `client/js/world/malecon*.js` y choca en `shared/map/malecon*.js`: cambia los dos. También la malla de los bots | `maleconMap`, `botsMalecon` |
| `maleconSouthLayout.js` | Suelo, agua y choques de la Zona Sur, y su dibujo (`maleconSouth*.js`). La puerta de la cabaña y el techo de la planta chocan con las medidas del dibujo (`maleconSouthIndustry.js`) | `maleconMap`, `maleconEntradas` |
| Caños de la Zona Sur | La orilla sale de `southCanalBanks` y llega hasta `SOUTH_CANAL_WEST_END`, pasado el límite del mapa: la usan el agua, el suelo, los árboles y el monte de afuera (`maleconBoundary.js`) | `maleconMap`, `botsMalecon` |
| Puerta y losa del pabellón de cristal, y portón de la cancha (`shared/map/maleconOpenings.js`) | El hueco se dibuja recortando el GLB (`client/js/world/maleconOpenings.js`, por el nombre de la malla) y choca aparte: la puerta en `EXTRA_DESTRUCTIBLE_WALLS` (`maleconMap.js`) y en `PAREDES_PABELLON` (Rust); la losa, en `PAVILION_SLAB` y en `LOSA_PABELLON` (Rust); el portón, al correr `node tools/maleconExtraColliders.mjs`. Cambia los dos y luego la fila «Malecón en Rust». El callejón de al lado sale de recortar la caja del restaurante (`DESTRUCTIBLE_MIN_CX`; en Rust, `DESTRUCTIBLE_CX_MINIMO`) | `maleconEntradas`, `botsMalecon` |
| `maleconRiverWall.js` | Muro dibujado, salida del río y bots (`riverLedgeExit`) | `maleconRiverWall`, `botsMalecon` |
| Árboles del Malecón | Se ocultan con `maleconTreeHidden` en servidor y cliente. Ocultarlos solo en el cliente deja un tronco invisible | `maleconLinkRoadTrees`, `fruitTrees` |
| Puente levadizo | Estado en `maleconSouthLayout.js` (`commandBascule`), choque en `maleconMovingColliders.js`, dibujo en `maleconBasculeGlb.js` | `maleconAttractions`, `maleconMap` |
| Luna del Río | `shared/map/ferrisRide.js` (medidas y recorrido), `server/room/interactables.js`, `main.js` y `maleconLoader.js`. Si cambia el tamaño de la cabina, cambian los límites y el asiento. `stepFerrisRider` tiene puerto en Rust (fila «Movimiento en Rust») | `maleconAttractions` |
| `client/js/player/soldierAvatar.js` | Lo usan nado, saltos, cobertura, vehículos y los 20 personajes | `soldierClips`, `parkourClips`, `swimAnim` |
| GLB de las armas nuevas (`tools/import_cc0_weapon.mjs --split`) | Los nombres de las piezas (`magazine`, `barrels`, `forend`, `slide`, `bolt`, `charging_handle`) los buscan `magazinePart.js`, `actionParts.js` y `MOVING_PARTS` de `tpWeaponMerge.js`. Al reimportar, vuelve a correr `tools/weapon_metal_from_color.mjs` (y `tools/sawed_off_barrels.mjs` en la recortada) | `actionParts`, `tpWeaponMerge`, `armasNuevas` |
| Salto en tercera persona (`client/js/player/jumpPhases.js`) | Despegue y nodo `air` del grafo (`soldierAnimGraph.js`), elección en `soldierClips.js` y hundimiento al aterrizar en `soldierAvatar.js` (`applyLandingDip`). La pose del aire sale de la velocidad vertical (`airControl.vy`): si cambia `jumpVelocity` o `gravity`, revisa las anclas `AIR_ANCHORS` | `saltoFases`, `soldierClips`, `parkourClips` |
| `client/js/player/tpSmoke.js` o los tiempos del gesto del porro | Clip `emote_fumar`, `shared/emotes.js` (`drags`, `exhales`), `smokeFx.js` y la boca medida de los 20 cuerpos | `emotePorro`, `emoteCull` |
| Personaje nuevo (`.glb`) o `client/js/player/rigProfile.js` | Se añade en `characterModels.js` y basta: `rigProfile.js` resuelve huesos, dedos y pose, y `clipRetarget.js` adapta los clips y ancla la cadera | `rigProfile`, `clipRetarget` |
| Escala o empuñadura de un personaje (`bodyScale` y `calibrateHandMount` en `soldierAvatar.js`, `rigRegistry.js`, `palmMeasure.js`) | La escala mide hasta `head_end` (1,744 m en los 20), no la caja con sombrero. Las excepciones por skin van en `rigRegistry.js`. Las herramientas de medida cargan los 20 cuerpos (`tools/lib/avatarNode.mjs`) | `rigRegistry`, `skinStretch` |
| Pesos de la piel de un personaje (`tools/fix_skin_weights.mjs`, `tools/close_skin_seams.mjs`) | Cortar entre brazo y tronco o entre muslos evita láminas estiradas pero abre huecos al animar (se ve el fondo); cerrarlos estira algo la axila. Si cierras las costuras de un cuerpo, apaga sus cortes en `REPAIR_OPTIONS` y baja su valor en `PENDING`. Si cerrarlas estira demasiado (brazo pegado al costado en un tramo largo), el cuerpo va de dos caras: `OPEN_SEAMS` en `tools/ajustes_skins_p2.mjs`, que si no lo vuelve a una cara | `skinSeams`, `skinStretch` |
| `client/js/player/camera.js` | Todas las posturas, vehículos, cobertura y nado | `vistasCamara` |
| `shared/vehicles.js` | Física, altura de los ojos, asientos, `vehicleCabins.js` y `vehicleModels.js`. `VEHICLE_TYPES` y los asientos tienen puerto en Rust (fila «Movimiento en Rust») | `civilVehicles`, `vehicleModels` |
| Objetos repetidos en el Malecón (`InstancedMesh`) | `maleconCulling.js` e `instanceCulling.js` deciden cuáles se dibujan | `maleconCulling` |
| `server/nav/*` | La llave es mapa y semilla. La malla del Malecón tarda unos 34 s; mientras tanto los bots esquivan sin ella | `botsMalecon` |
| `weaponHeldInGroup` (`shared/weaponGroups.js`) o cómo se recoge un arma (`server/room/loot.js`) | `botCanCarryGun` en `server/room/botLoot.js`: si el bot cree que puede recoger algo que no, se queda rondándolo | `botsMalecon` |
| `shared/math.js`, `shared/detMath.js` o una función de `Math.*` nueva en la simulación | En `shared/`, `sin`, `cos`, `tan`, `pow`, `**`, `exp`, `atan2`, `atan`, `asin` y `acos` van con `dsin`, `dcos`, `dtan`, `dpow`, `dexp`, `datan2`, `datan`, `dasin` y `dacos` de `detMath.js` (ESLint lo exige): las de `Math` cambian entre motores y sistemas (Chrome y Node ya dan otros bits en `exp`, `tan`, `atan` y `asin`). `log`, `log2`, `log10`, `log1p`, `expm1`, `sinh`, `cosh`, `tanh` y `cbrt` están prohibidas: si hacen falta, se portan primero a `detMath.js`. Los puertos de Rust en `rust/cocora-math` deben dar lo mismo bit a bit: vuelve a correr `tools/rust/vectores*.mjs` y `cargo test`. En Rust nunca `f64::sin`, `f64::round`, `f64::hypot` ni `f64::powf`: usa `cocora_math::js` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1a») | `detMath`, `cocoraWasm` y las de `rust/` |
| Terreno del Valle (`shared/map/terrain.js`), cauce del río (`getWaterChannelAt` y vecinas en `shared/math.js`), angostamientos de `shared/map/bridges.js` o `shared/map/pois.data.js` | El puerto de Rust en `rust/cocora-map` debe dar lo mismo bit a bit: vuelve a correr `node tools/rust/hornearValle.mjs` y `node tools/rust/vectoresValle.mjs rio terreno nivelar espacial estructuras formas props mapa`, y luego `cargo test`. Si no, falla el CI ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1b») | `cocoraWasm` y las de `rust/` |
| Estructuras del Valle (`shared/map/buildings.js`, `eraStructures.js`, `destructibleHouses.js`, `orientedBox.js`, `footprint.js`), `shared/spatial.js`, `shared/physics/collisionProxy.js` o los datos `eraCollisionProxy`, `casas3d`, `puentes3d` y `eventos3d` (`*.data.js`) | El puerto de Rust en `rust/cocora-map/src/estructuras/` debe dar lo mismo bit a bit, en el mismo orden de llamadas. Con datos nuevos, `node tools/rust/hornearValle.mjs` rehace `rust/cocora-map/datos/estructuras.bin`; luego `node tools/rust/vectoresValle.mjs nivelar espacial estructuras formas props mapa --traza`, `node tools/rust/huellaValle.mjs datos` y `cargo test`, que dice la primera mutación distinta. Si no, falla el CI ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1c-1») | `cocoraWasm` y las de `rust/` |
| Escenarios pequeños en Rust: `shared/map/scenarios/` (también sus `*.data.js`) o `shared/map/containers.js` | El puerto de Rust en `rust/cocora-map/src/escenarios/` debe dar lo mismo bit a bit. Con datos nuevos, `node tools/rust/hornearEscenarios.mjs`; luego `node tools/rust/vectoresEscenarios.mjs --detalle` y `cargo test`, que dice la primera hoja distinta. Una clave nueva en el mapa de un escenario hace fallar `vectoresEscenarios.mjs` hasta que se agregue en `tools/rust/huellaEscenarios.mjs` y en Rust. Si no, falla el CI ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-1») | `cocoraWasm` y las de `rust/` |
| Malecón en Rust: `shared/map/maleconMap.js` (Central, Norte y Sur), sus `*.data.js`, `maleconSouthLayout.js`, `maleconRiverWall.js`, `maleconMovingColliders.js`, `ferrisRide.js`, `maleconUnified.js` o `skatepark.js` (con `skateparkHeights.data.js`) | El puerto de Rust en `rust/cocora-map/src/malecon/` (la Zona Sur en `malecon/sur/`, el mapa unido en `malecon/unido/`) debe dar lo mismo bit a bit. Con datos nuevos, `node tools/rust/hornearMalecon.mjs`; luego `node tools/rust/vectoresMalecon.mjs --detalle` y `cargo test`, que dice la primera hoja distinta. Una clave o una función nueva en el mapa de un sector, en el mapa unido o en `southContext` hace fallar `vectoresMalecon.mjs` hasta que se agregue en `tools/rust/huellaMalecon.mjs` (`CLAVES_SECTOR`, `CLAVES_UNIDO` y sus funciones) y en Rust. Si no, falla el CI ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2a» a «Fase 1d-2c-2») | `cocoraWasm` y las de `rust/` |
| Props del Valle (`shared/map/props.js`, `rockShape.js`, `natureColliders.js`), `assembleMap` de `shared/mapGen.js` o `resolveSlidingHorizontal` de `shared/physics/collision.js` | El puerto de Rust en `rust/cocora-map/src/props/`, `formas.rs`, `mapa.rs` y `deslizar.rs` debe dar lo mismo bit a bit, con las mismas llamadas al generador en el mismo orden. Si cambian los contornos o los troncos, `node tools/rust/hornearValle.mjs`; luego `node tools/rust/vectoresValle.mjs formas props mapa --traza` y `cargo test`, que dice la primera mutación distinta. Un dato nuevo del mapa o una lista nueva de `props` hace fallar `vectoresValle.mjs mapa` hasta que se agregue en `tools/rust/huellaValle.mjs` y en Rust. Si no, falla el CI ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1c-2») | `cocoraWasm` y las de `rust/` |
| Movimiento en Rust: `shared/physics/playerController.js`, `collision.js`, `vault.js`, `cover.js`, `vehicleController.js`, `helicopterController.js`, `bodyPush.js`, `shared/vehicles.js` (`VEHICLE_TYPES`, asientos), `shared/map/ferrisRide.js` (`stepFerrisRider`), `shared/shield.js`, `shared/downed.js` o las constantes de movimiento de `shared/config.js` | El puerto de Rust en `rust/cocora-sim/` debe dar lo mismo bit a bit, paso a paso. Corre `node tools/rust/hornearSim.mjs` (constantes y tipos de vehículo), `node tools/rust/vectoresSim.mjs --traza` (o solo `vectoresSim.mjs vehiculos --traza`) y `cargo test`, que dice el primer paso y la primera hoja distintos. Una clave nueva del estado, de los eventos o del vehículo hace fallar `vectoresSim.mjs` hasta que se agregue en `CAMPOS_ESTADO`, `CAMPOS_EVENTOS` o `CAMPOS_VEHICULO` (`tools/rust/huellaSim.mjs`) y en Rust. Si cambias el recorrido de `tools/rust/recorridoSim.mjs` o `recorridoVehiculos.mjs`, cambia igual `rust/cocora-sim/src/recorrido.rs` o `recorrido_vehiculos.rs`. Si no, falla el CI ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1e-1» y «Fase 1e-2») | `cocoraWasm` y las de `rust/` |
| Predicción con WASM (`client/js/net/wasmSim.js`, `rust/cocora-sim/src/puente.rs` y `cliente.rs`) | Los campos del puente van en el mismo orden en Rust y en JS. Un campo del estado que el cliente puede no tener va en `ABSENT_AS_DEFAULT` solo si JS lo lee igual ausente que con su valor por defecto. Algo que cambie colisionadores a más de `SYNC_RADIUS` del jugador, o fuera del reloj de atracciones, debe seguir llegando a Rust. Un estado del mapa que la física lea y no sea un colisionador (como `br.broken` de los puentes, que llega con `puente_roto`) necesita su propio aviso en `syncMap`. El paso se elige en `net/prediction.js` y `player/controller.js` | `wasmSim` (pide `npm run wasm`) |
| Códec en Rust: columnas, tipos o escalas de las tablas binarias (`shared/snapshotBinary.js`, `*_FIELDS` de `shared/snapshotCodec.js`) | `rust/cocora-proto` debe leer lo mismo. Corre `node tools/rust/hornearProto.mjs`, `node tools/rust/vectoresProto.mjs`, `cargo test` y `npm run wasm` (un WASM viejo con otro tipo y las mismas columnas no se detecta solo). Si no, falla el CI | `wasmProto` (pide `npm run wasm`), `cocoraWasm`, `snapshotCodec` y las de `rust/` |
| Repetir en Rust (`tools/replay/`): el `stepPlayer` que importa `server/room/playerActions.js`, los métodos de `SimCliente` o las cuentas y la salida de `client/js/net/wasmSim.js` | `stepSpyLoader.mjs` engancha ese import por su ruta. `replayWithRust.mjs` usa `layout`, `value`, `same`, `outLen`, `disabled` y `stats` de `wasmSim.js`. Un método nuevo de `SimCliente` que cambie su estado va en `tools/replay/simLog.mjs` y en `rust/cocora-sim/src/bitacora.rs` | `replayRust` (pide `npm run wasm`) |
| Informe `MEDIDA`: sus campos (`client/js/net/wasmReport.js`, `reportInfo` de `main.js`) o cómo lo escribe `server/clientErrors.js` | `tools/replay/readReports.mjs` lo lee, decide la tabla de la fase 1 y muestra el ping y las correcciones por mapa para la de la fase 2; `rust/cocora-server/src/registro.rs` lo escribe igual en el servidor de Rust: `modo` va primero entre los campos y un campo que falta no pasa | `readReports`, `wasmReport`, `clientErrors`, `rustServidorRegistro` |
| Estado de la sala que decide la partida (jugador, arma, botín, puertas, balas, granadas, contenedores, marcador) o el formato de las grabaciones | `server/recording/stateDigest.js` lo resume en cada tick: un dato nuevo va ahí, o Rust podría equivocarse en él y aprobar. Si cambia lo que se resume, sube `RECORDING_VERSION` en `matchRecorder.js`; las grabaciones viejas dejan de servir | `stateDigest`, `replayMatch`, `replayRust`, `salaRust` |
| Reglas de combate en Rust: `shared/fireModes.js`, `spread.js`, `ballistics.js`, `suppressor.js`, `bulletSim.js`, `hitbox.js`, `armor.js`, `shield.js`, `grenade.js`, `heavyFlight.js`, `placedExplosives.js`, `weapons.js`, `weaponGroups.js`, `weaponVariants.js`, `crate.js`, `reloadPlan.js`, `sights.js`, `teamMode.js`, `resurgenceMode.js`, `revive.js`, `downed.js`, los rayos (`shared/physics/rapierWorld.js`, `raycast.js`) o las armas, los explosivos y el botín de `shared/config.js` | El puerto de Rust en `rust/cocora-rules/` (y `rust/cocora-rayos/`) debe dar lo mismo bit a bit. Corre `node tools/rust/hornearReglas.mjs` (datos), `node tools/rust/vectoresReglas.mjs --traza` y `cargo test -p cocora-rules -p cocora-rayos`. Una clave nueva en un arma, un explosivo o un tipo de botín detiene `hornearReglas.mjs` hasta que se agregue ahí y en `arma.rs`. Lo que solo usa el cliente no tiene puerto. Si no, falla el CI ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2b») | Las de `rust/` |
| Sala en Rust: `server/gameRoom.js`, `server/roomInputs.js` o, en `server/room/`, `lobby.js`, `mapLoad.js`, `teams.js`, `resurgence.js`, `playerActions.js`, `swimming.js`, `loot.js`, `interactables.js`, `combat.js`, `bullets.js`, `lagCompensation.js`, `explosives.js`, `placedExplosives.js`, `containers.js`, `pings.js`, y de los bots, `bots.js`, `botLoot.js`, `botNav.js` y `botTactics.js`; también `shared/emotes.js` y `shared/pings.js` | Lo que corre en Resurgimiento, con los bots a pie, tiene puerto en `rust/cocora-sala/`, un método por función y en el módulo del mismo tema. Debe dar el mismo estado y los mismos avisos en cada tick, con las mismas peticiones de azar en el mismo orden. En `server/gameRoom.js`, `server/room/` y `server/nav/` tampoco va `Math.sin` y compañía: usa `detMath.js` (ESLint lo exige). Compila `cocora-sala` y corre las cuatro pruebas. Para una partida nueva, agrega su guion en `test/helpers/resurgenceScripts.mjs` o, si es de bots, en `botScripts.mjs`. Un campo nuevo de `bot.ai` va en `Memoria` (`bots.rs`) y en `fila_memoria` (`resumen.rs`): el resumen de cada tick no lo trae, solo `--traza`. Si no, falla el CI ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2c» y «Fase 2d») | `salaRust`, `salaRustPartidas`, `salaRustBots`, `salaRustBotsPartidas` (piden el binario) |
| Navegación de los bots en Rust: `@recast-navigation/*` en `package.json`, `server/nav/navGeometry.js`, `navService.js` o `botCrowd.js` | `rust/cocora-bots` debe dar lo mismo bit a bit: corre `node tools/rust/vectoresNav.mjs --traza` y `cargo test -p cocora-bots`. Los `AGENT_PARAMS` también están en `puente/puente.cpp` y en `tools/rust/escenaRecast.mjs`. Con otra versión del paquete hay que traer su commit de Recast (`recast/ORIGEN.md`), rehacer la escena pequeña con la orden de `rust/cocora-recast-paridad/tests/escena_minima.rs` y correr `cargo test -p cocora-recast-paridad`. Si no, falla el CI | `botsMalecon`, `salaRustBots` y las de `rust/` |
| `socket.io` en `package.json` o `rust/cocora-server` | El cliente del navegador debe seguir entrando al servidor de Rust. En `socketioxide`, los manejadores van sin `async` (si no, los mensajes se desordenan) y se registran en el middleware (si no, se pierde lo que llega apenas se conecta), y antes de cerrar una conexión se manda el cierre (si no, se pierde lo último) ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2a» y «Fase 2e») | `rustSocket`, `rustServidor` (piden el binario) |
| Red en Rust: `server/connections.js`, `validation.js`, `staticFiles.js`, `buildId.js`, `clientErrors.js`, `lanAddresses.js`, las carpetas y direcciones de `server/index.js`, `server/room/tickScheduler.js`, los envíos de `server/gameRoom.js` (`self_state`, `lobby_state`, `game_started`), el codificador de `shared/snapshotCodec.js` y `snapshotBinary.js`, o los saneadores de `shared/` (`text.js`, `loadout.js`, `testField.js`, `gunGameMode.js`, `pings.js`) | Tienen puerto en `rust/cocora-server` (y el codificador, en `rust/cocora-proto` y `cocora-sala`). Con un mensaje, un límite o un saneador distinto, `node tools/rust/vectoresLimpieza.mjs` y `cargo test -p cocora-server`; con el `world_tick`, `node tools/rust/vectoresProto.mjs` y `cargo test -p cocora-proto`. Si no, falla el CI ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2e») | `rustServidor`, `rustServidorHttp`, `rustServidorRegistro`, `rustServidorPartidas`, `salaRust` (piden el binario) |
| Inicio de partida o cambio de mapa | `lobby.js` (`beginMatchMap`), `mapLoad.js`, `buildMatchMap` en `main.js` y `resetMatchInteractState` | `cargaMapa`, `mapasSeparados` |

Cada prueba es `test/<nombre>.test.js`.

## Cosas que no se ven a simple vista

- Si alguien reporta un cierre, un congelamiento o un error, mira primero `logs/errores-AAAA-MM-DD.log`: los navegadores de los jugadores avisan ahí (`client/js/core/errorLog.js`, `server/clientErrors.js`).
- `npm run dev` usa `node --watch`: reinicia el servidor al cambiar un archivo de `server/` o `shared/` y, en Windows, a veces con solo abrirlo. Saca a todos de la partida. Antes de editar o leer esas carpetas, mira si hay alguien jugando en ese servidor.
- El servidor manda. Si algo solo se cambia en el cliente, al jugador lo devuelve a su sitio.
- Lo que se mueve (puente, rueda, carrusel, parque) sale del reloj de atracciones compartido, no de un reloj del cliente.
- El pasajero de la Luna del Río se guarda en el marco de la cabina. Moverlo en coordenadas del mundo trae de vuelta el temblor.
- El interior de los carros civiles solo se muestra en primera persona (`setInteriorView`). Si se muestra siempre, la carrocería se ve deformada.
- Con el navegador oculto el juego baja a 1–6 FPS y el servidor corrige al jugador. No saques conclusiones de movimiento así.
- Dos superficies planas a menos de ~4 cm una de otra parpadean vistas desde lejos. Sepáralas más o usa `polygonOffset`. El plano cercano de la cámara cambia con la altura (`client/js/core/nearPlane.js`): no lo fijes en otra parte.
- Al generar texturas en un `canvas`, no apliques desenfoque por cada punto: eso llevó la carga del mapa a más de 50 s.
- Las pruebas `viewmodelBuildQueue` y `viewmodelVisible` a veces fallan con el equipo cargado. Córrelas solas antes de darlas por rotas. El paseo de 40 s de `botsMalecon` usa azar nuevo en cada corrida (falla cerca de 1 de cada 350): el mensaje dice la semilla, y `maleconRoom(6, semilla)` lo repite igual.

## Detalle por tema

- [docs/ATRACCIONES_MALECON.md](docs/ATRACCIONES_MALECON.md): puente levadizo, Luna del Río y carrusel.
- [docs/ANIMACIONES_NADO.md](docs/ANIMACIONES_NADO.md): nado, cobertura y saltos.
- [docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md](docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md): paquete de animaciones de Meshy.
- [docs/CASAS_3D.md](docs/CASAS_3D.md): agregar casas, puentes y regalos.

Las listas de "Pendientes" de esos documentos pueden estar viejas. La lista vigente es la de `CAMBIOS.md`.
