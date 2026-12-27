# Plan: ampliar el Valle del Cocora a 960 × 960 m

Propuesta del 26 de diciembre de 2026. No hay código cambiado: este documento dice qué habría que hacer, en qué orden y qué puede salir mal. Las medidas salen de generar el mapa con la semilla 12345 y de contar usos en el código ese día.

## Por qué 960 m

El objetivo son partidas de hasta 50 jugadores. Hoy el mapa mide 640 × 640 m (0,41 km², 0,34 km² jugables sin el río ni las paredes).

| Mapa | Área | Jugadores | m² por jugador |
|---|---|---|---|
| Cocora hoy | 0,41 km² | 50 | 8 200 |
| PUBG Haven | 1 km² | 32 | 31 250 |
| Fortnite (estimado) | 5,5 km² | 100 | 55 000 |
| Cocora a 960 m | 0,92 km² | 50 | 18 400 |
| Cocora a 1 200 m | 1,44 km² | 50 | 28 800 |

A 960 m queda la mitad del espacio por jugador que en Haven: apretado, pero con sitio para aterrizar y equiparse. A 1 200 m el mapa se sentiría vacío con menos de 30 jugadores y la malla del terreno crecería 3,5 veces.

## Lo que hay hoy

| | Hoy |
|---|---|
| Medio lado | 320 m (`WORLD_HALF`) |
| Rejilla del terreno | 320 × 320 celdas de 2 m (`GRID_SIZE`, `CELL_SIZE`): 103 000 vértices |
| Desnivel | de 8,9 a 58,2 m |
| Sitios con nombre | 10, más 3 cerros |
| Edificaciones | 15 casas y 12 construcciones de época; 12 de las 15 casas están al este del río |
| Cruces del río | 2 puentes (z = −64 y 56) y 2 vados (z = −128 y 122); además se cruza nadando |
| Botín | 74 puntos y 195 regalos |
| Árboles | 700 (195 palmas de cera, 225 de niebla, 85 de selva, 75 palmas de selva, 60 guaduas, 60 plátanos) |
| Zona | arranca con 365 m de radio; fases a 245, 160, 92, 38 y 0 m; 6 minutos |
| Avión | 38 m/s: cruza el mapa en unos 17 s |
| Malla de los bots | de 8 a 26 s en este equipo |
| Tope de jugadores | 24 humanos y 8 bots |

## Decisiones que hay que tomar antes

**1. Cómo crece la rejilla del terreno.** Es la decisión con más consecuencias.

- **Celdas de 3 m, mismas 320 × 320.** No aumenta ni un vértice, ni la memoria, ni la física. El relieve queda más burdo: el río, de 20 m de ancho, pasa de 10 a 7 celdas de orilla a orilla. El Gran Malecón ya trabaja así, con celdas de 5,5 m.
- **480 × 480 celdas de 2 m.** Mismo detalle que hoy, con 231 000 vértices (2,25 veces más) en el dibujo y en el mundo de colisión.

Recomendación: empezar con celdas de 3 m. El equipo de prueba va a 30–34 FPS, sin margen. Si el relieve se ve pobre, se pasa a 2 m después de medir.

**2. Hacia dónde crece.** Dos caminos:

- **Crecer hacia afuera** 160 m por cada lado, dejando donde están la plaza, el pueblo, el río y los sitios actuales, y llenar el anillo nuevo con sitios nuevos.
- **Estirar todo** multiplicando las posiciones por 1,5.

Recomendación: crecer hacia afuera. Las coordenadas actuales siguen valiendo (unos 129 de los 343 archivos de prueba generan este mapa o abren una sala sobre él, varios con posiciones fijas) y el espacio nuevo trae contenido nuevo. Estirar deja los mismos 10 sitios más lejos entre sí.

**3. Cuántos jugadores de verdad.** El tope de hoy es 32. Llegar a 50 es un trabajo aparte del mapa y hay que medirlo primero (fase 0).

## Fases

### Fase 0. Medir 50 participantes en el mapa actual

Antes de tocar el mapa: una partida con 50 participantes en el Cocora de hoy, midiendo los FPS con 49 personajes a la vista, el tiempo de cada tick del servidor y el peso de las instantáneas por jugador. Hace falta subir de forma temporal el tope de bots, que hoy es 8 (`server/room/lobby.js`).

Si a 50 el juego no llega a 30 FPS en el equipo de referencia, ampliar el mapa no resuelve nada y el plan cambia de prioridad.

**Resultado (26 de diciembre de 2026).** Medido en el equipo de referencia (Intel UHD 620), mapa actual.

Servidor y red, con `node tools/perf/tick_bench.mjs <bots> 1800 <humanos>` (90 s de partida, presupuesto de 50 ms por tick):

| Participantes | Tick mediano | Tick p99 | Tick máximo | Red por jugador |
|---|---|---|---|---|
| 1 humano + 7 bots | 1,1 ms | 3,1 ms | 12 ms | 8,8 KB/s |
| 1 humano + 49 bots | 4,3 ms | 12,6 ms | 18 ms | 29,7 KB/s |
| 25 humanos + 25 bots | 2,9 ms | 8,6 ms | 21 ms | 32,8 KB/s |
| 50 humanos | 1,9 ms | 4,2 ms | 27 ms | 16,1 KB/s |

El servidor tiene margen: el peor tick con 50 usa la mitad del presupuesto. De red, 50 jugadores a 33 KB/s son 1,6 MB/s de subida en el servidor (13 Mbit/s): bien en una red local, justo para servir desde una casa por internet. Los humanos de la prueba no mandan pasos ni disparan, así que el dato real será algo mayor.

Cliente, con `node tools/perf/game_perf.mjs <salida> alta 1` (Chrome con la GPU real, 1366 × 768, resolución fija, sin bajada automática de calidad):

| Momento | Bots | FPS | Fotograma mediano | CPU por fotograma | Llamadas de dibujo | Triángulos |
|---|---|---|---|---|---|---|
| En el avión | 8 | 16,3 | 67 ms | 33 ms | 257 | 1,07 M |
| En el avión | 49 (44 a bordo) | 10,1 | 100 ms | 76 ms | 598 | 3,14 M |
| En el suelo | 8 | 17,0 | 66 ms | 16 ms | 385 | 1,89 M |
| En el suelo | 49 (47 vivos) | 3,5 | 100 ms | 63 ms | 881 | 2,44 M |

- **Con 50 el cliente no llega.** En el avión el límite pasa a ser la CPU: 76 ms por fotograma, es decir 13 FPS como techo aunque la gráfica sobrara. Cada personaje de más cuesta cerca de 1,2 ms de CPU por fotograma a esa distancia.
- **En el suelo hay además parones.** La mediana es de 100 ms, pero el 5 % de los fotogramas pasa de 700 ms y el peor llegó a 967 ms, con la CPU en 138 ms como mucho: es la tarjeta gráfica la que se queda esperando. Las texturas en memoria suben de 418 a 552 (cada bot trae uno de los 20 personajes) y la memoria de JavaScript de 386 a 476 MB.
- **Ojo con la referencia.** Con 8 bots ya son 17 FPS en esta configuración, limitada por la gráfica (1,9 millones de triángulos). El juego real sube a unos 30 FPS porque baja la resolución sola; esa bajada no arregla un límite de CPU.
- **Qué no cubre.** Los bots caen cerca unos de otros y se midió en los 8 s siguientes a aterrizar: es el peor momento. Con la gente repartida por el mapa cuesta menos, pero no se midió cuánto.

**Conclusión de la fase 0:** el servidor y la red aguantan 50; el cliente no, en este equipo. Antes de agrandar el mapa hay que abaratar a los personajes (animación y dibujo por distancia, menos variedad de texturas a la vez) o aceptar un tope menor. Ampliar el mapa ayuda en parte, porque reparte a la gente, pero no en el avión ni en los sitios donde todos caen.

**Después de abaratar a los personajes (mismo día).** En el avión con 49 bots: de 10–12 a 14 FPS, CPU de 71–76 a 51–53 ms por fotograma y triángulos de 3,1–3,4 a 1,7–1,9 millones. En el suelo con 49 la CPU queda en 28 ms y manda la gráfica (14 FPS frente a 17 con 8 bots). Qué se hizo y qué falta está en `CAMBIOS.md`. Sigue sin llegar a 30 FPS en el avión con 50 en este equipo en calidad alta y resolución fija; falta medirlo con la bajada automática de resolución, que es como se juega.

Para repetirla: `MAX_BOTS` (variable de entorno del servidor, `server/room/constants.js`) sube el tope de bots de la sala, que por defecto sigue en 8, y `GAME_PERF_BOT_COUNT=49` hace que `game_perf.mjs` lo use y mida también dentro del avión.

### Fase 1. Que el tamaño sea del mapa y no una constante

Sin cambiar el mapa todavía. Hoy `WORLD_HALF` aparece en 15 archivos de `shared/`, 3 de `server/`, 7 del cliente y 6 pruebas; `GRID_SIZE` y `CELL_SIZE`, en 13 archivos. El patrón `map.worldHalf ?? WORLD_HALF` ya existe en 24 archivos por el Gran Malecón.

- El Cocora declara su propio medio lado y su tamaño de celda, como hace el Malecón.
- `shared/map/terrain.js`, `buildings.js`, `props.js`, `math.js` y `shared/physics/rapierWorld.js` leen esas medidas del mapa.
- En el cliente: `world/terrain.js`, `trailBranches.js`, `foliage.js`, `groundCover.js`, `horizonLandscape.js` y `ui/minimap.js`.
- Los escenarios pequeños (`pueblo_atomico`, `carguero`) y el campo de pruebas se quedan en 640 m.

Criterio para cerrar la fase: con el tamaño en 320, la huella del mapa (`mapFingerprint`) sale idéntica.

### Fase 2. Terreno a 960 m

- **Borde y cerros.** La pared del borde se calcula con la distancia a `WORLD_HALF`: se corre sola al nuevo límite. Los tres cerros se llevan al anillo exterior y se suben a 90–120 m, con un piedemonte de 10 a 25°.
- **Río.** La fórmula del cauce vale para cualquier z, así que se alarga hacia el norte sin tocarla. La laguna del sur está fija entre z = 194 y 296: hay que decidir si se queda ahí, ya en medio del mapa, o se corre al nuevo extremo sur.
- **Cruces.** De 4 a 6: un puente y un vado más, en el tramo nuevo del norte y en el del sur.
- **Senderos.** Aprovechar para trazarlos con curvas, no como las 21 rectas de hoy.

### Fase 3. Contenido para el espacio nuevo

- **Sitios con nombre:** de 10 a 16 o 18. Al menos 4 de los nuevos van al oeste del río, que hoy tiene 3 casas contra 12 del este.
- **Edificaciones:** de 27 a unas 45, para mantener cerca de una por jugador a 50.
- **Botín:** duplicar puntos y regalos.
- **Vegetación:** hoy va con topes fijos (195 palmas, 225 árboles de niebla, 290 arbustos y así cada lista de `props.js`). Pasarlos a densidad por hectárea, para que el mapa grande no quede ralo, y de paso llevar el bosque a las laderas.
- **Fauna y cultivos:** proporcionales al área.

### Fase 4. Reglas de la partida

- **Zona.** Radio inicial de 365 a unos 550 m y radios de fase a 370, 240, 140 y 55 m. A la velocidad de borde de hoy la partida duraría unos 9 minutos. Hay que decidir si se acepta o se acelera el borde.
- **Zona según los jugadores.** Con 16 o menos, que arranque en el radio de hoy: así un mapa de 960 m no queda vacío en partidas chicas.
- **Avión.** A 38 m/s cruzaría el mapa en 25 s. Revisar la altura y la ventana de salto.
- **Vehículos y paquetes aéreos:** más puntos, porque las distancias crecen.
- **Bots.** La malla se arma por teselas y su número crece con el área, 2,25 veces. A partir de los 8–26 s de hoy serían entre 18 y 60 s, si el tiempo crece en la misma proporción (no está medido). Mientras tanto los bots esquivan sin ella, como ya pasa en el Malecón.

### Fase 5. Lo que se dibuja

- Minimapa (`client/js/ui/minimap.js`).
- Paisaje del horizonte y niebla: el horizonte arranca donde se acaba el suelo.
- Carga por bloques de la vegetación y el pasto.
- Las 10 fotos de carga del Cocora y la portada (`tools/capture_cargas.mjs`), que quedan viejas.

### Fase 6. Pruebas y cierre

- Regenerar la huella del mapa.
- Revisar las pruebas que usan `WORLD_HALF` y las que dependen del borde.
- Novedad para los jugadores, `CAMBIOS.md` y `CLAUDE.md`.

## Riesgos

| Riesgo | Qué tan probable | Cómo se reduce |
|---|---|---|
| Medidas fijas del Cocora que se escapan. `CLAUDE.md` lo señala como el error más repetido | Alta | La fase 1 va sola y se cierra con la huella idéntica antes de agrandar nada |
| FPS por debajo de 30 | Alta sin cuidado | Celdas de 3 m, vegetación por densidad con distancia de dibujo, y medir en la fase 0 y tras la fase 3 |
| 50 jugadores no caben por red o por CPU, con cualquier mapa | Sin medir | Fase 0 |
| Mapa vacío con pocos jugadores | Alta | Zona inicial según el número de jugadores |
| Bots sin malla el primer minuto | Media | Armarla desde la sala, como hoy, y medir cuánto tarda |
| Carga del mapa más lenta | Media | El terreno es el 44 % de la generación; con celdas de 3 m no crece |
| Partidas demasiado largas | Media | Decidir la duración en la fase 4, no al final |
| Choque con el trabajo de otros chats | Alta hoy | Hay cambios sin commit de varios chats, entre ellos casas rehorneadas que ya tienen la huella del mapa en rojo. Conviene un commit limpio antes de empezar |

## Lo que no cambia

- El Gran Malecón, los dos escenarios pequeños y el campo de pruebas.
- Las coordenadas de la plaza, el pueblo de Salento y los 10 sitios actuales, si se crece hacia afuera.
- El protocolo de red: las posiciones viajan en milímetros con enteros de 32 bits y el servidor acepta hasta ±10 000 m.

## Orden y tamaño del trabajo

Es una estimación de orden de magnitud, no un compromiso.

| Fase | Tamaño |
|---|---|
| 0. Medir 50 participantes | Pequeño |
| 1. Tamaño por mapa | Mediano, y es el que más cuidado pide |
| 2. Terreno | Mediano |
| 3. Contenido | Grande |
| 4. Reglas | Pequeño |
| 5. Dibujo | Mediano |
| 6. Pruebas | Pequeño |

Las fases 0 y 1 se pueden hacer y dejar en el juego sin que el jugador note nada. Desde la fase 2 el mapa cambia, y conviene hacerla junta con la 3 y la 4 para no publicar un mapa grande y vacío.

## Cuándo se da por hecho

- Con 50 participantes, 30 FPS o más en el equipo de referencia.
- Nadie muere en los primeros 10 segundos por caer todos en el mismo sitio: al menos 16 sitios con botín repartidos en las dos orillas.
- Con 12 jugadores la partida no se siente vacía.
- La huella del mapa es estable y las pruebas pasan.
