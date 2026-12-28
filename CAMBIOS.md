# Cambios de la rama que aún no están en main

Qué trae de nuevo la rama `feat/texturas-casas-ventanas-puertas-paracaidas` respecto a `main` (`4db17c5`, ya fusionado aquí). Revisado el 15 de diciembre de 2026.

Cómo está armado el proyecto y qué se afecta al tocar cada parte: [CLAUDE.md](CLAUDE.md).

**Estado:** el 24 de diciembre de 2026 todo lo de este archivo se subió a `main`, y la rama quedó en el mismo punto. Lint y tipos pasan; de las pruebas solo fallan a ratos `botsMalecon` y una de `shield` (ver Pendientes).

La fusión trajo de `main` el combate por zonas del cuerpo, los abatidos en Equipos y el modo Resurgimiento (Pueblo atómico y Carguero). Cómo conviven con lo de esta rama:

- Un solo catálogo de mapas: ids en `shared/maps.js`, generadores en `shared/map/mapRegistry.js`.
- Battle Royale, Equipos y Práctica usan el mapa elegido en la sala; Resurgimiento usa su escenario sin cambiar esa elección (`lobbyChosenMapId`).
- El cuerpo por zonas respeta la cobertura (`coverBodyDrop` en `shared/hitbox.js`).
- El reloj de la zona empieza cuando todos aterrizan, también en el Malecón.

## El espectador no veía lo mismo que el jugador (28 de diciembre de 2026)

Reporte del usuario: por el puente, un jugador veía piedras y él, que lo espectaba, no.

- **Causa.** Lo que se dibuja por cercanía (cantos rodados, espuma y pasto alto a 110 m; coberturas a 320 m; pasto y flores; detalle de los árboles; centro del mapa de sombras) se decidía con la posición del jugador local (`world.updateRenderBudget(localPlayer, …)` en `main.js`). Quien mira a otro tiene su jugador parado en otro sitio: el cuerpo donde murió o, si entró con la partida en curso, el punto fijo (40, 52, 0). A 52 m de altura, además, el pasto ni se generaba.
- **Arreglo** (`client/js/core/renderViewer.js`, `pickRenderViewer`): mirando a otro, el punto es el jugador que se sigue; en cámara libre, repetición de la muerte y vista del dron, la cámara; vivo, el propio jugador, como antes.
- **Comprobado con dos clientes** en el Cocora: el segundo entró con la partida en curso y siguió al primero, a 152 m de su propio punto. Los 7 bloques de piedras encendidos quedaron todos a menos de 97 m del espectado y a más de 111 m del punto del espectador, y había pasto. Prueba: `espectadorVeIgual`.
- **No es esto:** el mapa de los dos es el mismo (misma semilla, comprobada al entrar). Lo que sí puede seguir distinto entre dos jugadores es lo que depende de la calidad de cada equipo (con poca calidad el pasto y las piedras pequeñas se dibujan menos lejos).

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
- Pruebas: `dobleSalto` (física) e `impulsoSalto` (gesto). Pasan `saltoFases`, `swimming`, `vaultObstacles`, `cover`, `paracaidasCasas`, `soldierClips`, `gameRoom` y `dispararCorriendo`. **Sin probar en una partida.**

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

## Viento de los árboles: el tronco quieto y las hojas moviéndose (27 de diciembre de 2026)

Reporte del usuario: en el Cocora los árboles se movían enteros, con toda la estructura. El viento desplazaba cada vértice en proporción a su altura (`createWindFoliageMaterial`), así que el árbol se inclinaba como un bloque, tronco incluido: medio metro en la punta de un árbol de 16 m.

- **Pesos por vértice** (`client/js/world/treeSway.js`, atributo `aSway` que hornea `unityNature.js` en el modelo y en su versión lejana): cuánto tiembla como hoja (0 a 1) y cuánto se dobla con la racha (metros de «altura», con el cuadrado de la altura desde donde el tronco cede: la base no se mueve).
- **Qué es hoja en cada especie.** Los modelos traen una sola malla y una sola textura, así que no hay piezas separadas. Árbol de selva y de niebla: las tarjetas que usan la mitad de abajo del atlas (v > 0,5), la misma regla de `treeCrown.js`. Palmas y plátano: la copa empieza a una altura fija y lo que se aleja del eje es hoja. Guadua: hojas a todo lo alto.
- **Cuánto cede el tronco** (`TREE_SWAY`): árbol de selva y de niebla, nada hasta el 40-45 % de la altura y arriba un 22 % del vaivén de antes; palma de cera, cimbrea desde el pie (50 %); palma de selva, desde el 10 % (50 %); guadua, entera desde el pie (85 %); plátano, desde el 15 % (45 %).
- **Sombreador** (variante `-sway` de `createWindFoliageMaterial` en `materials.js`, `uLeafAmp`): las hojas tiemblan cada una con su fase, hasta 11 cm en los árboles altos y 7 en el plátano. Es un programa nuevo; se crea con los prototipos, antes del precalentado. Arbustos, cafetos, pasto y helechos siguen con el viento de siempre (en una mata baja inclinarse desde el pie es lo correcto).
- **Visto en una partida** (práctica, Cocora, calidad alta): dos fotogramas con el viento en momentos distintos y su diferencia. En el árbol de selva el tronco no cambia y las hojas sí; en la palma de cera el tronco cede a lo largo y el penacho se mueve; la guadua se dobla entera. Sin errores de sombreador. No se vio en movimiento continuo (el navegador de prueba va a pocos FPS).
- **Sin tocar.** Los árboles del Malecón, los frutales y los procedurales de respaldo usan otro material. La sombra de los árboles no sigue al viento (ya era así).
- Pruebas: `vientoArboles` (nueva; carga los modelos de verdad). Pasan `copasLejanas`, `fruitTrees` y `gpuWarmUp`.

## Las zonas de impacto siguen a la cabeza al mirar arriba y abajo (27 de diciembre de 2026)

Tercer paso de la lista de cinemática inversa («mirar hacia donde se apunta»). **El dibujo ya lo hacía**: torso, cuello y cabeza siguen la mirada (`soldierAvatar.js`, paso 2 de la pose) y el servidor inclinaba las zonas con ella. Lo que no cuadraba eran las zonas con el dibujo.

- **Medido con la receta de `tools/hitbox_measure.mjs`** (centro de la cabeza dibujada frente al de su zona; su radio es 13 cm). De frente coincidían (3 cm). Mirando abajo la cabeza dibujada baja y la zona no bajaba: 8 cm de diferencia a 0,5 rad y 17 a 1 rad de pie; 21 agachado andando. Mirando arriba la zona se echaba atrás menos que el dibujo: 9 cm a 1 rad de pie, 15 agachado andando.
- **Arreglo** (`hitboxLook`, `hitboxWaistY` y `rayHitsBody` en `shared/hitbox.js`): mirando abajo las zonas de encima de la cintura, además de adelantarse, bajan (14 cm la cabeza a 1 rad, con el ángulo elevado a 1,5); mirando arriba se echan atrás con 0,44 m por metro y radián en vez de 0,30; y agachado la cintura desde la que se mueven es 0,75 m en vez de 1 m.
- **Después:** de pie, 4 cm o menos en toda la mirada; andando, 8 o menos; agachado andando, 8 o menos.
- **Sin tocar.** Agachado y quieto, el centro de la zona de la cabeza va 13 cm por delante del punto medio de los huesos también de frente: esa cápsula está ajustada a la piel, no a los huesos, y no se cambió; respecto a ese punto de partida ahora se mueve con la mirada a 8 cm o menos. La puntería de los bots (`bodyPoint`) sigue sin contar la mirada del blanco.
- **Cambia el combate:** un tiro a la cabeza de quien mira muy abajo o muy arriba ahora da donde se ve la cabeza. Lo usan el servidor y la distancia de puntería del cliente (el mismo código). **Hay que reiniciar el servidor.**
- Pruebas: `miraZonas` (nueva). Pasan `hitbox`, `cover`, `melee` y `bulletSim`. Sin probar en una partida.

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

## Árboles de rayos de la cámara en un hilo aparte (27 de diciembre de 2026)

Perfilando la entrada a Práctica en el Cocora, armar los árboles de cajas (three-mesh-bvh) del rayo de cámara ocupaba unos 2,5 s del hilo principal (204 geometrías, 522 000 triángulos). Ya iba en ratos libres, pero una geometría grande no se puede partir.

- **Cambio** (`client/js/world/raycastAccel.js`, `scheduleBoundsTrees` en `client/js/world/terrain.js`): los árboles se arman en un trabajador, una geometría tras otra. Se le manda una copia de posiciones e índice y devuelve el árbol; la geometría que se dibuja no cambia. Mientras llega, el rayo usa el recorrido normal, igual que antes.
- **El trabajador** es el que trae three-mesh-bvh ya empaquetado con three (`src/workers/generateMeshBVH.bundled.worker.js`): un trabajador no ve el importmap de la página. `server/index.js` lo sirve en `/vendor/three-mesh-bvh-workers` y `electron-builder.servidor.json` lo copia al instalador.
- **Respaldo:** sin `Worker`, o si el archivo no carga, vuelve al armado en ratos libres de antes. `flushBoundsTrees` sigue armando en el acto lo que falte.
- **Medido** (una corrida antes y una después, Práctica en el Cocora, calidad alta, Chrome sin ventana con la caché de shaders llena): el armado pasa de unos 2,5 s a menos de 0,1 s en el hilo principal; las 204 geometrías quedan con árbol. Las cuatro tareas de ~0,8 s del comienzo de la partida siguen ahí: no eran esto.
- **Sin comprobar:** el instalador de Electron con el archivo nuevo (no se compiló).
- **Hay que reiniciar el servidor** para que sirva el trabajador; con un servidor viejo el cliente avisa en la consola y usa el respaldo.
- Pruebas: tres nuevas en `raycastAccel` (con un trabajador de mentira). Pasan `cargaMapa`, `armadoPorTramos`, `vistasCamara`, `staticFiles` y `desktopServer`.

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

## El juego se congelaba varios segundos al entrar a la sala (26 de diciembre de 2026)

En `logs/errores-*.log` había decenas de avisos «CONGELADO · en la sala» de 3,5 a 11 s, entre 20 s y 2 min después de abrir el juego, en cualquier calidad y siempre en la Intel UHD 620. Aún sin commit.

- **Causa.** El precalentado de shaders (`warmUpGpu`, `core/quality.js`) compilaba cada programa para dibujar directo en el lienzo (salida sRGB) cuando la escala interna era 1, pero con postproceso (brillo y color, calidades media y alta) la escena se dibuja en la textura del reescalado (salida lineal), que es otra variante de cada programa. El primer fotograma de la sala compilaba de golpe esas variantes: 39 programas nuevos y 5,0 s con el hilo parado en `getProgramInfoLog`. La regla estaba escrita dos veces y no coincidía: `upscaler.scale < 0.999` en `main.js` y otra más amplia en `SceneUpscaler.render`.
- **Arreglo.** Una sola regla, `SceneUpscaler.usesTarget()` / `sceneTarget()`, que usan `render`, el precalentado (`getSceneTarget`) y `prerenderView`. Además el destino ya no cambia en plena partida: con postproceso «en reserva» (el gobernador lo salta en su último escalón, `setPostFx(null, true)`) o con una escala que puede bajar de 1 (`alwaysTarget`), la escena sigue yendo a la textura. Antes ese cambio pedía otra vez la otra variante de todo. El precalentado compila también los cuatro programas del postproceso (`postFx.warmScenes()`, cada pase con su destino real) y los de profundidad del primer mapa de sombras, que three dibuja antes de contar las luces del fotograma.
- **Medido** en esta máquina, calidad alta, con la caché de shaders del navegador anulada (una constante distinta en cada shader, como un perfil recién creado): el primer fotograma de la sala pasó de 5,0 s a 1,2 s y de 39 programas nuevos a 8. Saltar el postproceso ya no compila ninguno. Pruebas: `upscaler`, `movilCalidad`, `postFx`, `gpuWarmUp`.
- **Cómo se midió.** Un puente local delante del servidor de prueba que añade la cabecera `Document-Policy: js-profiling` (para `new Profiler()`) y mete un script que anota los huecos del hilo principal, envuelve las llamadas de WebGL (con la pila de las lentas) y le pone la sal a los shaders. `window.__boot.programsAtShaders` y `programsFirstFrame` dicen qué programas se crearon en el primer dibujo; comparando sus `cacheKey` sale qué opción cambió.
- **No bastó (mismo día).** Con el arreglo ya puesto, el navegador del jugador (Edge) avisó tres congelamientos más en la sala: 3,5 s al abrir y 4,3 y 4,7 s al volver de dos partidas. Se midió la vuelta a la sala con el mismo método (abandonar y dejar que la partida termine, calidad alta, caché de shaders anulada) y en el navegador de prueba no hay ningún hueco de más de 0,4 s: no se reproduce. Lo que corre ahí es `backToLobbyWork` (`lobbyShowcase.resume`, que recupera su contexto WebGL; `needCharacter`; los retratos) y, si la partida terminó, `onReturnedToLobby` (`setWeaponSkins`, entre otros).
- **El aviso ahora dice la causa.** `client/js/core/freezeProbe.js`: un perfilador de JavaScript del navegador (`new Profiler`, una muestra de la pila cada 20 ms) y los fotogramas largos (`long-animation-frame`). Al detectar un congelamiento, `errorLog.js` le pide el resumen de ese tramo y lo manda en el aviso: las funciones donde estuvo parado el hilo con su parte del tiempo, y qué tarea ocupó el fotograma. `server/staticFiles.js` manda `Document-Policy: js-profiling` con la página, que es lo que deja crear el perfilador; sin él quedan los fotogramas largos. `?sinperfil` lo apaga. Comprobado de punta a punta con un bloqueo provocado de 4,2 s: el aviso llegó a `logs/` con «fotograma de 4330 ms: 4200 ms (anónima) [TimerHandler:setTimeout]». Las muestras de código pegado desde la consola salen «sin pila a la vista» (el navegador solo da las de archivos del juego). Pruebas: `congeladoCausa`, `clientErrors`, `staticFiles`.
- **Siguiente paso:** leer el próximo «CONGELADO · en la sala» de un jugador en `logs/errores-*.log`: trae las funciones. No se midió cuánto cuesta el perfilador en plena partida; si se nota, limitarlo a la sala.
- **Queda.** En ese primer fotograma aún se crean 8 programas (unos 0,5 s con la caché vacía): los brazos de primera persona (variante sin mapa de entorno), calcomanías, huellas y casquillos (se compilan sin instancias y se dibujan con ellas), las dos partículas de `three.quarks` y una variante de profundidad con textura. En la pantalla de carga hay una pausa de 2,3 s: 1,4 s son el shader con que three convierte el mapa de entorno, que se compila en el primer uso. Al pulsar JUGAR, armar el mapa detuvo el hilo 3,1 s. No se sabe por qué el navegador del jugador llega con la caché de shaders vacía en cada carga; con el arreglo ya no depende de ella.

## Cultivos sin árboles en medio y disparo al correr (26 de diciembre de 2026)

Dos ajustes pedidos tras jugar el pueblo. Aún sin commit.

- **Parcelas de café despejadas.** El rectángulo de cada parcela solo existía en el dibujo del cliente, así que el reparto de naturaleza no lo conocía y dejaba palmas, árboles, rocas, muros, barriles o bancas en medio de las hileras (de 11 a 22 objetos por mapa en las semillas medidas). Ahora el rectángulo está en `shared/map/coffeePlots.js` y `buildProps` (`shared/map/props.js`) quita lo que cae dentro, con 1 m de margen: el objeto reserva su sitio como antes, pero no choca, no entra en su lista y al final se borra su reserva (`SpatialExclusionGrid.unregister`), para que las hileras sigan de largo. Hecho así, el resto del mapa queda exactamente donde estaba: comparado con el mapa anterior en tres semillas, ningún objeto se movió. Los árboles del borde y de las esquinas se quedan. Prueba: `cultivosLibres`.
- **Disparar corriendo.** Antes se disparaba en pleno esprint con el arma cruzada delante del pecho (tercera persona) o bajada (primera). Ahora cada disparo de un arma de fuego corta el esprint 0,4 s (`MOVEMENT_CONFIG.sprintFireHoldSec`): el arma sube a apuntar y el personaje sigue al trote (5,5 m/s en vez de 8,2), sin detenerse; si se deja de disparar con Shift apretado, vuelve a esprintar. No aplica a puños, armas blancas ni granadas. El cliente lo marca en cada paso con el botón nuevo `PLAYER_INPUT_BUTTONS.FIRE_HOLD` (noveno bit: la máscara de `server/validation.js` pasó de `0xff` a `0x1ff`), así que la predicción y el servidor simulan lo mismo. En tercera persona el arma sube desde el primer tiro aunque el cuerpo aún no haya frenado (`justFired` en `selectCarryPose`). Prueba: `dispararCorriendo`.
- **Zona del Cocora en 6 minutos.** `STORM_PHASES` (`shared/config.js`) pasó de 3 min 17 s a 6 min desde que todos aterrizan hasta el cierre total: esperas de 70, 45, 35, 25 y 20 s (antes 28, 18, 15, 12 y 10) y cierres de 48, 38, 32, 26 y 21 s (antes 32, 26, 22, 18 y 16). Los radios y el daño de cada fase no cambian. El borde va a 1,8-2,5 m/s (antes 2,4-3,75). El Gran Malecón (5 min 34 s) y los escenarios pequeños (3 min 35 s) quedan igual.
- **Prueba de las marcas.** `pingsYBotTactics` fallaba desde que la `L` toma la bebida: exigía que `input.js` no nombrara `KeyL`. Ahora comprueba que la `L` no marca y que sí llama a `tryDrink`.
- **Sin tocar:** las construcciones de época pueden caer en una parcela (pasa en la semilla 12345): moverlas cambia el reparto de todo lo que viene después. Los bots no usan el botón (se mueven con su propia lógica).
- **Sin probar:** disparar corriendo con otra persona mirando (los tiempos se revisaron en Práctica y con pruebas, no en una partida con gente).

## Registro de tirones: atascos y ráfagas de los pasos de cada jugador (26 de diciembre de 2026)

Un jugador reportó que al dispararle a un rival en movimiento, este «se pega» un instante y luego «se lanza» en esa dirección. La causa probable, aún sin confirmar: el servidor solo mueve a un humano con los pasos que manda su juego (`runQueuedInputSteps`); si dejan de llegar se queda quieto y, cuando llegan juntos, se pone al día a más del ritmo normal. Esto solo mide; no cambia el movimiento.

- **Qué hay.** `server/inputStalls.js` cuenta, por jugador y solo durante la partida, los atascos (3 ticks o más sin pasos, 150 ms) y cómo se vació la ráfaga. Los engancha `server/room/playerActions.js` (tres llamadas a `this.inputStalls?.`) y el resumen sale en `announceGameOver` (`lobby.js`). Lo enciende `server/index.js`; `TIRONES=0` lo apaga. Los bots no pasan por ahí.
- **Dónde leerlo.** `logs/tirones-AAAA-MM-DD.log` (la misma carpeta de los errores). Una línea por atasco: `Nombre · quieto 500 ms (iba a 5,5 m/s) · llegaron 30 pasos juntos · se puso al día en 250 ms a ×2,4 del ritmo normal (máx 10 pasos en un tick) · recorrió 2,7 m`. Al final de la partida, una línea `RESUMEN` con cada jugador (también en la consola, con `[tirones]`).
- **Cómo decidir.** Si el rival que se vio dar el tirón tiene atascos a esa hora con «iba a» mayor que 0, la causa es esta y toca suavizar la ráfaga o el dibujo del remoto. Si no tiene, la causa está en quien mira (fotogramas o su propia red). «Pasos tirados» es otra cosa: la cola se llenó y ese jugador rebotó.
- **Pendiente:** jugar una partida con gente y leer el archivo. Una partida que termina sin `announceGameOver` no deja resumen, pero sí las líneas de cada atasco. Prueba: `tirones`.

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

## `npm start` toma el puerto de un servidor viejo (25 de diciembre de 2026)

El 25 el arranque falló cinco veces con `EADDRINUSE` porque el 3000 lo tenía un servidor que había quedado abierto.

- Con el puerto ocupado, el servidor pregunta `/health`: si responde otro servidor de este juego y el arranque viene de una terminal, lo cierra y toma el puerto (`server/portTakeover.js`). Saca a quien esté en el viejo.
- Sin terminal (una prueba, un chat) no lo toca: dice qué proceso lo tiene y sale. `TOMAR_PUERTO=1` o `0` lo fuerza. Si lo ocupa otro programa, tampoco se toca.
- Probado con dos servidores en el 3190; el camino de la terminal real no se probó desde aquí. Prueba: `node --test test/tomarPuerto.test.js`.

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
- Se creó la nueva casa `casa-cafetera-cocora-amplia` (`Modelos 3D/Elementos 3D/Casas 3D/casa-cafetera-cocora-amplia`, clave `finca_cocora_amplia`) con proporciones amplias para 1ª y 3ª persona (3,80 m de altura libre interior, arco interior de 3,20 × 3,20 m, puerta doble de 2,60 × 2,85 m, corredor frontal abierto sin rejas de 2,80 m y patio trasero con tapias bajas y lavadero), guardada con `NO_INCLUIR` para revisarla en `npm run visor:casas` antes de integrarla. El visor incluye cámara `Interior` y botón `Sin techo` para inspeccionar por dentro.
- Se rehízo la casa `finca_destructible_v2` en `Modelos 3D/Elementos 3D/Casas 3D/finca-bloques-v3` (`buildFincaBloquesV3`), reemplazando a `v2_destructible-3d-farm-house` (marcada con `NO_INCLUIR`): casa de pueblo cafetero de un piso (cal blanca, zócalo azul añil de 0,95 m, teja de barro, 11,80 × 12,73 × 6,14 m, techo interior de 3,42 m, sala con baldosa ajedrez de 20 × 20 cm, alcoba, cocina con chimenea delgada de ladrillo, baño y patio trasero), horneada con `npm run casas` a `client/assets/models/structures/finca_destructible_v2.glb` (385 KB, 5 puertas, 8 ventanas y 461 cajas de colisión).
- Se creó la casa de pueblo tradicional `casa-pueblo-colombiano` (`Modelos 3D/Elementos 3D/Casas 3D/casa-pueblo-colombiano`, clave `casa_pueblo_colombiano`) basada en el plano colonial colombiano (andén y fachada con zócalo añil, portón principal, zaguán, sala principal, alcobas amobladas con cama y mesita, corredores abiertos en torno a un patio central con pileta, cocina de leña, traspatio con baño completo y decoración con materas detalladas de hojas/flores y tinajas), guardada con `NO_INCLUIR`. Se actualizó `docs/CREAR_CASAS_3D.md` con los requisitos mínimos obligatorios (sala, cuarto con cama, cocina, baño interior o en patio, patio con decoración y ajuste exacto de ventanas).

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
- **Novia, textura nueva:** hecha con Meshy a partir de una imagen de referencia (tela vieja y deshilachada, tono marfil) y puesta sobre las UV de siempre; el rig no cambió. Detalle y archivos de trabajo: [docs/PROGRESO_PERSONAJE_3D.md](docs/PROGRESO_PERSONAJE_3D.md).
- **Casas del Cocora más anchas:** las fincas modulares v1 y v2, `finca_destructible` y la choza salen 1,3 veces más anchas (`casa.json` `{ "ancho": 1.3 }`, opción nueva de `tools/bake_casas_3d.mjs`); la altura no cambia. El espacio libre sobre la cabeza ya era de 2,4 a 4,5 m en las plantas bajas. Áreas pisables: choza 19→37 m², finca 75→133, modular v1 29→59, modular v2 42→89. Las 9 casas siguen colocándose en 24 semillas. Las puertas dobles pueden medir hasta ~2,4 m (se derriban con la jamba de su lado). Hubo que regenerar las huellas del mapa (`test/fixtures/mapFingerprint.golden.json` y `DEFAULT_MAP_FINGERPRINT`).
- **Árbol de niebla:** las mismas hojas con forma (1 918 → 2 660 triángulos; son 225 y no tienen versión lejana: en una vista de bosque el fotograma tarda ~11 % más). Los racimos de los dos árboles quedan dentro de su caja original, así no cambian de tamaño.
- **Árbol de selva:** hojas con forma (racimos recortados, `tools/build_jungle_leaves.mjs`; 2 998 → 2 782 triángulos) y raíces que siguen el terreno en pendiente (`client/js/world/treeRoots.js`, solo dibujo: la colisión no cambia). El hueco máximo bajo las raíces pasa de 3,2 a 0,8 m. La versión lejana del árbol no cambia.
- **Petro, hueco en la espalda del saco:** los cortes de la axila (los que evitan que el brazo arrastre la tela) dejaban ver el fondo al apuntar y correr. `character_daniel.glb` lleva ahora un forro por dentro (670 triángulos, pesos de columna, total 11 138) que lo tapa; las láminas no cambian (59). Queda una abertura pequeña al nadar.
- **El Pibe, machete en el cinto:** con la pantaloneta que vuela la hoja quedaba a 10-13 cm de la pierna; ahora `rigRegistry.js` le limita lo que sale la cadera (`holster.beltMaxOut`, 0,14 m) y queda a 1-8 cm. `measureHolsterFit` acepta esa excepción para cualquier personaje.
- **Cobertura baja sin asomarse:** los brazos son del clip `anim_cubrirse_bajo`; la guardia del arma ya no los aplasta (`tpCarry.js`, `coverLow`). Prueba de regresión del conjunto: `test/animPipeline.test.js`. Estado de la auditoría: [docs/PROGRESO_FIX_ANIMACIONES.md](docs/PROGRESO_FIX_ANIMACIONES.md).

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

Sobre `docs/AUDITORIA_ANIMACIONES_PERSONAJES.md`. Lo ve todo jugador en tercera persona y lo ven los demás.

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

Informe: [AUDITORIA_INDIVIDUAL_SKINS.md](AUDITORIA_INDIVIDUAL_SKINS.md).

- **Escala sin sombrero ni pelo.** Antes la caja completa del cuerpo medía 1,78 m, así que el sombrero de la paisa la dejaba 11 % más baja y el de la maga la agrandaba ×1,148. Ahora el hueso `head_end` queda a 1,744 m en los 20 personajes (`bodyScale` en `soldierAvatar.js`). Sin `head_end` o con `heightFrom: 'box'` se usa la caja de antes.
- **`client/js/player/rigRegistry.js`** (nuevo): excepciones opcionales por skin (`heightFrom`, `scaleOverride`, `family`, `fingers`, `hipsRest`, `handMount` ya aplican; `bodyOffsetZ` y `reachScale` están reservados y aún no los usa nadie). Un personaje nuevo sigue necesitando solo su `.glb` y una línea en `characterModels.js`. Hoy solo trae La Garra (`fingers: false`). No se movió ningún `.glb`.
- **Centro de palma** (`palmMeasure.js`, nuevo): descarta los vértices que se apartan de lado (mangas anchas). La empuñadura de la novia pasa de 4,6 a 3,3 de lado. El recorte de «60 % hacia el antebrazo» quedó **desactivado** (`PALM_KEEP_FRACTION = 1`): movía la empuñadura de todos 3,5 cm hacia los dedos, incluido el soldado base, y no acercaba a la novia ni a la ejecutiva al base. Sigue pendiente su palma corta (~8,5 frente a 12,9 del base).
- **Herramientas**: `tools/lib/avatarNode.mjs` ahora carga los 20 cuerpos (antes 15 de ellos caían al soldado base y salían con sus números) y `skinStretch.mjs` mide también `vault`, `trepar` y `abatido`. Con los cuerpos reales, el peor estiramiento es el de la novia (215 láminas, 22 cm), seguida de la paisa (80) y Petro (67).
- Pruebas nuevas: `test/rigRegistry.test.js`.

## 26. Personajes: reparación de pesos y limpieza de .glb (auditoría de skins, P1 y P2)

Detalle y tabla antes/después: [PROGRESO_AJUSTES_SKINS.md](PROGRESO_AJUSTES_SKINS.md).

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
- [ENCARGO_ARTISTA_3D.md](ENCARGO_ARTISTA_3D.md): lo que queda por hacer a mano en Blender, con reglas del juego, orden de trabajo y cómo comprobarlo.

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

Ver [AUDITORIA_INDIVIDUAL_SKINS.md](AUDITORIA_INDIVIDUAL_SKINS.md), [PROGRESO_AJUSTES_SKINS.md](PROGRESO_AJUSTES_SKINS.md) y [ENCARGO_ARTISTA_3D.md](ENCARGO_ARTISTA_3D.md). Lo que queda: pesos, falda y pelo de varios personajes necesitan trabajo manual de un artista; ningún método automático probado (reparto por sectores, pesos de Blender, suavizado de brazos) mejoró la piel.

## Mensajes de red nuevos (`shared/protocol.js`)

- **Cliente → servidor:** `MAP_LOADING`, `MAP_READY`, `PLAYER_INTERACT_ATTRACTION`, `PICK_FRUIT`, `SET_TIME_OF_DAY`, `DEV_SPAWN_VEHICLE`, `DEV_TELEPORT`.
- **Servidor → cliente:** `MALECON_PROP_DESTROYED`, `MALECON_TREE_HIT`, `MALECON_TREE_FELLED`, `ATTRACTION_STATE`, `CONTAINERS_DESTROYED`, `FRUIT_STATE`, `TIME_OF_DAY_CHANGED`, `BULLET_IMPACT`.
- **Otros:** botón `COVER` y modos `vault_climb`, `vault_hood` y `vault_window` (`shared/config.js`).
- **Cambiados (22 de diciembre de 2026):** `DRONE_INPUT` del Halcón lleva la mira en el suelo (`ax`, `az`) y si está fijada (`lock`); `DRONE_FIRE` lleva el arma y, en la ráfaga, `salvo`, `dx`, `dz` (`server/validation.js`). Desde el 23, `DRONE_INPUT` lleva además `trigger` (torreta), `SHOT_FIRED` puede traer `droneId` y `BULLET_IMPACT`, `fromDrone`.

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

- Huecos en la piel: ya no queda ningún personaje que deje ver el fondo (secciones «Personajes sin huecos en la piel» y «Personajes: vuelven los huecos y su causa»; se comprueba con `node tools/medir_huecos.mjs`). Falta mirarlo jugando. Montaña: volver a difundir sus pesos (`close_skin_seams.mjs montana`) baja su peor estiramiento de 24 a 7,4 cm; falta revisarlo en capturas antes de aplicarlo. Queda por decidir la tela de dentro que se ve en los de dos caras: en la falda de maga y el vestido de la novia sale como manchas oscuras. Para un cuerpo nuevo: probar primero `node tools/close_skin_seams.mjs <id>` y mirar `skinStretch`; si estira demasiado, añadirlo a `OPEN_SEAMS` y correr `node tools/ajustes_skins_p2.mjs <id>`.
- El pibe tiene 27 225 triángulos, por encima del tope de 25 000 de `tools/ajustes_skins_p2.mjs`: si se corre sin ids, lo simplifica.
- Confirmar en una partida con lanzacohetes que la pantalla ya no se congela (sección 17): está corregido y con prueba, falta jugarlo.
- Bots que se quedan quietos más de 10 s junto a la avenida y la baranda del río: por eso `botsMalecon` falla cerca de la mitad de las veces (medido en 28 corridas, igual antes y después de cambiar los caños).
- Prueba "escudo levantado" (`shield`, viene de `main`): falla de vez en cuando porque empieza en un punto al azar y, si cae en el agua, el escudo no cambia la velocidad. Darle un punto fijo en tierra. Las de `downed` y `javelin` ya se arreglaron así: siempre el mismo mapa (`DEFAULT_MAP_SEED`) y, la del abatido, un punto llano.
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

## Qué incluir en el commit

- **Sí:** `client/`, `server/`, `shared/`, `test/`, `tools/`, `CAMBIOS.md`, `CLAUDE.md` y los `.md` de `docs/`. El juego necesita los `.glb` nuevos de `client/assets/` (el mapa pesa unos 21 MB).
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
