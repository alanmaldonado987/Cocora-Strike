# Fase 3b de la migración a Rust: el Valle del Cocora a pie

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la sala de Rust juegue un Battle Royale completo en el Valle, entre personas y a pie, con el mismo estado y los mismos avisos que Node en cada tick.

**Architecture:** La sala deja de depender de `Escenario` y pasa a usar `MapaJugable`, que ya reúne los cuatro mapas. Las mallas de las edificaciones se hornean desde los `.glb` y entran al mundo de Rapier. Cada sistema nuevo (avión, casas y puentes, fauna, paquetes aéreos, vehículos parados) va en su módulo, con un guion que se graba en Node y se repite en Rust.

**Tech Stack:** Rust 1.100 y los crates de hoy, sin librerías nuevas; Node, `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md), «Fase 3a» (reparto) y «Paridad y pruebas». Plan anterior: [fase 3a](2026-12-24-fase3a-battle-royale-en-escenarios.md).

## Antes de aprobar

Tres cambios frente al reparto que aprobaste con la 3a:

1. **El servidor de Rust ofrece el Valle al terminar la 3d, no la 3b.** Sin subirse a los vehículos (3c) y sin bots (3d), una partida real quedaría a medias, y con una sola persona Node siempre agrega un bot. Hasta entonces, el Valle se prueba repitiendo grabaciones.
2. **Armar el mapa en otro hilo pasa también a la 3d.** Solo hace falta cuando el servidor ofrezca el Valle. No afecta la igualdad: ese trabajo adelantado no cambia el estado de la partida.
3. **Los vehículos sin conductor entran completos en la 3b:** reciben daño, explotan, ruedan y no dejan que nadie los atraviese. Las balas y las granadas los alcanzan desde el primer día. En la 3c queda lo de ir adentro: subir, conducir, cambiar de asiento, volcar a mano y volar el helicóptero.

Además, aquí se cierran las dos deudas de la 3a: recoger un dron del suelo, y el Atlas, las balas y el Javelin contra un dron. En el Valle los regalos del árbol de Navidad traen los dos drones.

Aprobar este plan aprueba solo la 3b. No incluye commits.

## Lo que ya se sabe

| Hallazgo (Valle con semilla 1) | Consecuencia |
|---|---|
| 42.474 colisionadores, contra 189 en el Pueblo y 2.768 en el Carguero | El resumen y la búsqueda por cercanía se miden al terminar la Task 1 |
| 9 modelos de edificación con malla propia: dos puentes, árbol de Navidad, parque, barriles, refugio, ruinas y dos helicópteros caídos | Se hornean esos 9, ya simplificados: 3,4 MB, 1,6 MB comprimidos. El árbol solo ya son 2,7 MB (134.000 triángulos) |
| 9 casas destructibles con 1.224 fragmentos, 105 puertas y 44 ventanas | `cocora-map` ya las arma; falta el estado que cambia (vida, fragmento caído) |
| 33 animales de 4 especies; 17 vehículos parados | La fauna usa el azar de la sala en cada decisión: el orden de las peticiones es parte de la prueba |
| Los pasos de caída libre, paracaídas, nado y vehículos ya están en `cocora-sim`, probados bit a bit | Falta lo que hace la sala con ellos, no la física |
| `puente_roto` ya existe en `MapaJugable` | Falta la vida de cada tramo y apagar su malla en Rapier |
| El azar del mapa (`createRNG(seed + 77)`) lo piden, en este orden, el avión, la zona y la fauna; el botín usa el de la sala | Una petición de más mueve todo lo que sigue |

## Global Constraints

- **Se trabaja en `dev-dairo`, en esta carpeta.** Sin worktrees, sin `push` y **sin commit** hasta que el usuario lo pida.
- **No se tocan `client/`, `server/` ni `shared/`.** Si aparece un error en JS, se anota y se porta igual.
- **Igualdad bit a bit.** Solo `cocora_math::js`; mismo orden de operaciones y mismas peticiones de azar. Ni los vectores ni las grabaciones se cambian para que una prueba pase.
- **Una función de la sala, un método de Rust,** en el módulo del mismo tema, con un `///` que nombra la de JS. Colecciones con orden de llegada: `IndexMap` y `shift_remove`.
- **Prueba primero.** Cada guion falla antes de portar, y al final una mutación de control debe fallar en el sitio esperado.
- **Lo ya hecho no cambia.** Las seis pruebas `salaRust*` siguen en verde al cerrar cada tarea.
- **Lo que no está portado no se aprueba:** subir a un vehículo, un bot en el Valle o pedir el Malecón devuelven `NoEntra`.
- **`rust/cocora-math/tests/data/rng.txt` no se toca.**

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `tools/rust/hornearMallas.mjs` (nuevo) | Lee los `.glb` con `shared/physics/glbMesh.js`, los simplifica como el juego y escribe `rust/cocora-rayos/datos/edificaciones.bin` |
| `rust/cocora-rayos/src/mallas.rs` (nuevo) | Lee ese archivo y agrega las mallas al mundo, con los puentes por tramos |
| `rust/cocora-sala/src/avion.rs` (nuevo) | Avión, salida por la rampa y paracaídas |
| `rust/cocora-sala/src/casas.rs` (nuevo) | Fragmentos de casas y tramos de puentes |
| `rust/cocora-sala/src/fauna.rs` (nuevo) | Animales |
| `rust/cocora-sala/src/paquetes.rs` (nuevo) | Paquetes aéreos |
| `rust/cocora-sala/src/vehiculos.rs` (nuevo) | Vehículos sin conductor |
| `rust/cocora-sala/src/{sala,vestibulo,royale,botin,balas,explosivos,colocados,puertas,agua,rebobinado,instantanea,codificador,resumen}.rs` | Las ramas del Valle de cada tema |
| `test/helpers/valleScripts.mjs`, `test/salaRustValle.test.js`, `test/salaRustVallePartidas.test.js` (nuevos) | Guiones y pruebas |

---

### Task 1: La sala sobre cualquier mapa, y los rayos del Valle

**Interfaces:**
- Consumes: `MapaJugable` y `MapaFisico` (`cocora-sim`), `MundoRayos::armar` (`cocora-rayos`).
- Produces: `Campo<MapaJugable>` en `Sala::campo`; `MundoRayos::armar_con_mallas(alturas, medio_ancho, idx, &[Edificacion])`; `MundoRayos::apagar_tramo(puente: usize, tramo: usize, roto: bool)`; `MapaJugable::{puertas, vidrios, contenedores, botin, salidas, area}` para lo que hoy se lee de `Escenario`.

- [x] **Step 1: Prueba que falla.** `rust/cocora-rayos/tests/valle_paridad.rs`: 20.000 rayos del Valle con semillas 1 y 7, la mitad dirigidos a las 9 edificaciones, contra los de Node (`tools/rust/vectoresReglas.mjs`, modo `rayosValle`): misma distancia, normal y colisionador. Otros 2.000 con dos tramos de puente caídos.
- [x] **Step 2:** `hornearMallas.mjs`, con `--comprobar`. El archivo guarda, por modelo, posiciones `f32` e índices `u32` tal como salen de `simplifyForCollision`.
- [x] **Step 3:** Las mallas en `MundoRayos`, en el mismo orden que `buildPhysicsSteps`: terreno, edificaciones, cajas y cilindros. Las cajas `era_structure` de una edificación con malla no entran.
- [x] **Step 4:** Cambiar `Campo<Escenario>` por `Campo<MapaJugable>` en `cocora-sala`. Sin otro cambio de comportamiento: las seis `salaRust*` en verde.
- [x] **Step 5:** Medir una partida del Pueblo y otra del Carguero antes y después con `repetir`: el tick no puede subir más de 5 %.

### Task 2: Empezar en el Valle, avión y paracaídas

**Interfaces:**
- Consumes: `Campo<MapaJugable>` de la Task 1.
- Produces: `Sala::avion: Option<Avion>`; `Sala::{crear_avion, abordar, avanzar_avion, saltar, completar_salida}`; el guion base `valle({ people, seed })`, que deja a las personas en tierra donde el guion diga.

- [x] **Step 1: Guion `salto`,** que falla con «el mapa cocora»: cuatro personas; una salta pronto, otra abre y cierra el paracaídas, otra no salta y la baja el avión al final de la ruta, y la cuarta se desconecta dentro. Otra partida con cada avión elegido y dos con «automático», que se alternan. Comprueba `player_cabin_disembark`, `player_jumped` y que todos aterrizan.
- [x] **Step 2:** Portar `createMatchPlane`, `boardPlane`, la rama del avión de `stepTick`, `handlePlayerJump` y `completePlaneExit`. `esperar mapa` detiene el avión.
- [x] **Step 3:** `game_started`, `joined_midgame` y `world_tick` con el avión. La zona espera a que todos aterricen.
- [x] **Step 4:** Coincide. Mutación: el `0.42` de `airMomentumX`.

### Task 3: Botín, regalos del árbol y río

**Interfaces:**
- Consumes: el guion `valle`.
- Produces: `Sala::repartir_regalos_del_arbol`; `createLootItem` con los tipos `drone_atlas` y `drone_halcon` ya recogibles.

- [x] **Step 1: Guion `botinValle`,** que falla: una persona abre los tres regalos del árbol y toma los dos drones; otra intenta tomar un segundo Atlas y no puede; se vuela el Atlas contra una casa; con el Halcón en órbita, otra persona le dispara con fusil y le lanza un Javelin fijado. Comprueba los motivos de `drone_destroyed`.
- [x] **Step 2: Guion `rio`:** nadar, sumergirse hasta ahogarse, apagarse el fuego al entrar al agua, intentar plantar una Claymore dentro, y caer al río con y sin paracaídas.
- [x] **Step 3:** Portar la rama sin `playBounds` de `spawnInitialLoot` (todo el catálogo, río, pendiente y exclusión) y `spawnTreeGifts`.
- [x] **Step 4:** Coincide en 5 semillas de mapa, solo el reparto inicial, y en los dos guiones. Mutación: el `16` de la distancia al río.

### Task 4: Casas y puentes que se rompen

**Interfaces:**
- Consumes: `MundoRayos::apagar_tramo`, `MapaJugable::puente_roto`.
- Produces: `Sala::{onda_en_casas, erosionar_fragmento, romper_fragmentos, onda_en_puentes}`; `celdas_sin_apoyo(casa)` en `cocora-rules`.

- [x] **Step 1: Vectores que fallan.** `findUnsupportedCells` y `distanceToCell` en las 9 casas, con 500 roturas al azar cada una.
- [x] **Step 2: Guion `demolicion`,** que falla: granadas, cohetes y C4 contra una casa hasta que se derrumba un piso, con puertas, vidrios y una Claymore apoyada; ráfagas de M2 contra un muro; los dos puentes, tramo por tramo, con alguien encima que cae al río; quien entra a mitad recibe el daño.
- [x] **Step 3:** Portar `damageHousesByBlast`, `erodeHouseChunk`, `breakHouseCells`, `resetBridges`, `damageBridgesByBlast` y sus `serialize*`.
- [x] **Step 4:** Coincide. Mutación: el `0.85` de la caída del daño en las casas.

### Task 5: Fauna

**Interfaces:**
- Consumes: `Sala::rodear` (`steerWithWhiskers`, en `bots.rs`), que hoy recibe un bot: se separa para que sirva también con un animal.
- Produces: `Sala::{poblar_fauna, danar_animal, avanzar_fauna}`; `cruce_del_rio` (`resolveRiverCrossingWaypoint`), que también usarán los bots en la 3d.

- [x] **Step 1: Guion `fauna`,** que falla: 1.500 ticks con los 33 animales sin que nadie los toque; después, un oso y un jaguar heridos que persiguen y atacan, uno que pierde a su presa cuando muere y otro que cruza un puente; un chigüiro que huye; un cóndor herido; y una baja con bala, con granada y con el Halcón, con su botín.
- [x] **Step 2:** Portar `wildlife.js`, los impactos de `bullets.js` y `explosives.js`, el rebobinado y el envío cada `WILDLIFE_EVERY_TICKS`.
- [x] **Step 3:** Coincide. Mutación: el `0.48` del sorteo de postura.

### Task 6: Paquetes aéreos y vehículos sin conductor

**Interfaces:**
- Consumes: `paso_vehiculo` (`stepVehicle`, `cocora-sim`).
- Produces: `Sala::{avanzar_paquetes, lanzar_paquete}`; `Sala::vehiculos: IndexMap<String, Vehiculo>` con `ocupantes`, para que la 3c agregue los asientos; `Sala::{aparecer_vehiculos, danar_vehiculo, destruir_vehiculo, avanzar_vehiculos, choques_de_vehiculos}`.

- [x] **Step 1: Guion `paquetes`,** que falla: de 150 a 700 s de partida con dos personas en tierra que caminan con la zona, los cuatro paquetes, y uno que se abre.
- [x] **Step 2: Guion `vehiculosParados`,** que falla: disparar a cada tipo hasta que explota; un C4 pegado a un carro que otra explosión mueve; el Javelin fijado a un carro; una granada que lanza la carrocería contra una persona; saltar por encima de un capó; y el chasis que desaparece a su tiempo.
- [x] **Step 3:** Portar `airdrops.js` y, de `vehicles.js`, todo lo que no pide un ocupante. `vehicle_enter`, `vehicle_exit`, `vehicle_seat` y `vehicle_flip` devuelven `NoEntra` solo cuando en Node harían algo.
- [x] **Step 4:** Coincide, también las tablas binarias de vehículos y fauna. Mutación: el `0.55` de `safeRadiusFraction` y el orden de `vehicleCollisions`.

### Task 7: Partida completa y azar

- [x] **Step 1: Guion `valleCompleta`:** cuatro personas desde el avión hasta que gana una, con todo lo anterior en la misma partida, y otra partida enseguida en el Carguero.
- [x] **Step 2: Azar:** 10 semillas de 1.200 ticks con los mensajes de siempre y los de avión, paracaídas y drones, válidos y a destiempo.
- [x] **Step 3:** Todo coincide. Medir el tick con `repetir`, contra Node, y anotarlo.

### Task 8: Cierre

- [x] CI: `hornearMallas.mjs --comprobar`, los vectores nuevos, `salaRustValle` y `salaRustVallePartidas`, y en sus rutas `shared/regalos.data.js` y `client/assets/models/structures/**`.
- [x] `docs/MIGRACION_RUST.md` («Fase 3b» y el reparto corregido), `CAMBIOS.md`, `CLAUDE.md` (sala, mallas y su herramienta) y la skill `cocora-rust-paridad`.
- [x] Comprobaciones: lint, tipos, las pruebas de JS en grupos paralelos, `cargo fmt --check`, `clippy -D warnings`, `cargo test --locked`, WASM y todos los `--comprobar`.
- [x] Escribir el plan de la 3c (vehículos) y pedir su aprobación.

## Riesgos

| Riesgo | Qué se hace |
|---|---|
| La malla del árbol de Navidad pesa más que las otras ocho juntas y puede dar un rayo distinto en una arista | La Task 1 le dirige rayos aparte. Si difiere, se detiene ahí y se revisa el orden de los triángulos antes de seguir |
| Las partidas del Valle tardan más en grabarse que las de un escenario | Los guiones empiezan con la gente en tierra cerca del sitio y se reparten en dos archivos que corren a la vez |
| La fauna acumula diferencias muy después del error | `--traza` escribe también la memoria de cada animal, como con los bots |
| `spawnInitialLoot` hace hasta 1.500 intentos por partida | El reparto se compara solo, en 5 semillas, antes de mezclarlo con los guiones |

## Diferencias al hacerlo

- `celdas_sin_apoyo` quedó como `Casa::sin_apoyo` en `cocora-map`, junto a las casas, y no en `cocora-rules`. Los puentes tienen su propio módulo, `puentes.rs`.
- Una explosión no mueve un vehículo y dos vehículos parados nunca chocan. El C4 que viaja pegado a un carro, el atropello y el choque entre vehículos pasan a la 3c.
- La Hummer tiene el capó más alto de lo que se puede saltar: el guion salta por encima de una moto. Las bicicletas no tienen vida y no explotan.
- Los cuatro paquetes solo caben en una partida si la zona se detiene; el guion lo logra con alguien que se congela en el aire.
- La memoria de los animales no se agregó a `--traza`: no hizo falta.
- `azarValle` no manda `vehicle_enter` ni `vehicle_flip`, que son de la 3c.
