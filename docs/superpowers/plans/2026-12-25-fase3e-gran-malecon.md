# Fase 3e de la migración a Rust: el Gran Malecón

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la sala de Rust juegue un Battle Royale completo en el Gran Malecón, con personas, bots, vehículos, río y atracciones, igual que Node en cada tick, y que el servidor de Rust lo ofrezca.

**Architecture:** El mapa unido (`MapaUnido`) y su física ya están portados. Falta darle su mundo de rayos, su botín y su zona, para que `cocora-sala` lo juegue como al Valle. Lo que solo existe ahí (árboles, objetos que se rompen, fruta, atracciones) va en dos módulos nuevos, y las ramas de los bots en los que ya existen.

**Tech Stack:** Rust 1.100 y los crates de hoy, sin librerías nuevas; Node, `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md), «Fase 1d-2c-2» (el mapa), «Fase 1e-2» (Luna del Río), «Fase 3d» y el reparto de «Fase 3a». Plan anterior: [fase 3d](2026-12-24-fase3d-bots-en-el-valle.md).

## Antes de aprobar

- **Al terminar, el servidor de Rust ofrece los cuatro mapas en Battle Royale.** Quedan para la 3f Equipos, Carrera de armas y Práctica. `npm start` sigue en Node.
- **Solo entra el mapa unido** (`malecon_rio`). Los sectores sueltos (`malecon_norte`, `malecon_central`, `malecon_sur`) no se eligen en la sala: siguen con su aviso.
- **Los errores de Node se copian, no se arreglan.** Por ejemplo, el carro que sale lanzado al pegar contra el borde de la orilla (está en Pendientes de `CAMBIOS.md`).
- **La sesión en la LAN no cambia:** sigue pendiente y no bloquea esta parte.

Aprobar este plan aprueba solo la 3e. No incluye commits.

## Lo que ya se sabe

| Hallazgo | Consecuencia |
|---|---|
| `cocora-sim` ya trata el Malecón como mapa físico: suelo, agua, corriente, piezas que se mueven con el reloj (`mover_reloj`) y mando del puente levadizo (`levadizo`) | Caminar, nadar, conducir y la cabina de la rueda no se vuelven a portar |
| `Campo::de_mapa`, `armado`, `exclusion`, `puntos_de_botin`, `Plano::de` y la geometría de los bots devuelven vacío con el Malecón | Son los seis huecos por donde entra |
| El mundo de rayos de Node excluye las piezas que se mueven (`rapierWorld.js:230`) | En Rust también: las balas atraviesan la rueda igual que en Node |
| El Malecón no tiene casas, puertas, vidrios, puentes que caigan, cuevas ni animales, y `getSlopeAt` siempre da 0 | Esos módulos corren con listas vacías; hay que comprobar que no pidan azar de más |
| El avión cruza en diagonal, la zona usa `STORM_PHASES_LONG`, `stormStart` y `clampStormCenter`, y el botín de campo tiene su propia regla de agua y de límite | Son ramas cortas en `avion.rs`, `tormenta.rs` y `botin.rs` |
| El resumen de cada tick ya trae lo destruido, la fruta y el reloj; quién va montado y el puente levadizo van en el aviso `attraction_state` | No hace falta tocar `server/recording/`, y las grabaciones siguen en versión 5 |
| La malla entera toma en Node, en este equipo y sin más carga, 4,1 s, más 0,6 s de geometría y 0,9 s del mapa. Los 34 s de `CLAUDE.md` son de otra medida | Las pruebas normales van sin malla o con un trozo; una sola usa la malla entera |
| Los 33 vehículos del Malecón son civiles (motos, taxis y carros), sin helicóptero | Los bots no vuelan ahí; las ramas de conducir son las de la 3d más las del Malecón |
| `isEnclosed` guarda casillas en un `Set` de textos y explora en profundidad | El orden importa: pila y conjunto, con la misma llave |

## Global Constraints

- Igualdad bit a bit con Node en cada tick: mismo estado, mismos avisos y las mismas peticiones de azar en el mismo orden. No se cambian vectores ni grabaciones para que pasen.
- Solo `cocora_math::js` para matemáticas. Identificadores en español, con `///` que nombra la función de JS.
- No se toca `client/`, `server/` ni `shared/`.
- Lo que la sala no juega devuelve `NoEntra`, nunca en silencio.
- Cada guion comprueba que lo que quería sí pasó, y cada tarea termina con una mutación de control que falla en el sitio esperado y se restaura.
- Las grabaciones tienen nombres de personas: no van a git ni al CI.

## Review Focus

- Alguien va en la cabina de la rueda cuando la rueda se destruye, cuando muere, cuando se desconecta y cuando acaba la partida: se baja, y en la siguiente no aparece montado. (Task 4)
- Alguien o un carro está sobre el puente levadizo cuando se abre. (Task 4)
- Morir ahogado en el río rescata a la persona en el paseo; morir de otra forma en el agua, no. (Task 2)
- Un bot cae al río, a un caño o al borde de un puente: sale, y no se queda ahí toda la partida. (Task 6)
- Una partida nueva después de otra en el Malecón: árboles, fruta, objetos rotos y puente vuelven a empezar. (Task 7)

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `rust/cocora-rayos/src/lib.rs` | `MundoRayos::del_malecon`, con las piezas móviles por fuera |
| `rust/cocora-sim/src/mapa.rs`, `rust/cocora-map/src/malecon/unido/` | `armado`, `exclusion` y `puntos_de_botin` del Malecón |
| `rust/cocora-sala/src/{plano,avion,tormenta,botin,vehiculos,agua}.rs` | Las ramas del Malecón de cada tema |
| `rust/cocora-sala/src/malecon.rs` (nuevo) | Objetos que se rompen, árboles y fruta |
| `rust/cocora-sala/src/atracciones.rs` (nuevo) | Rueda, carrusel, puente levadizo y su reloj |
| `rust/cocora-bots/src/geometria.rs` | Suelo del Malecón para la malla (`maleconTerrainTriangles`) y `maleconRegion` |
| `rust/cocora-sala/src/{bots,bots_aire,bots_conducir}.rs` | Las ramas de los bots |
| `rust/cocora-server/src/{mallas,conexiones}.rs`, `rust/cocora-sala/src/vestibulo.rs` | Ofrecer el mapa |
| `test/helpers/maleconScripts.mjs`, `test/salaRustMalecon.test.js`, `test/salaRustMaleconPartidas.test.js` (nuevos) | Guiones y pruebas |

---

### Task 1: A pie por el Malecón

**Files:** los de `cocora-rayos`, `cocora-sim`, `cocora-map` y `plano.rs`, `avion.rs`, `tormenta.rs`, `botin.rs`, `vehiculos.rs`, `vestibulo.rs`; pruebas nuevas.

**Interfaces:** Produces: `MundoRayos::del_malecon(&MapaUnido) -> MundoRayos`; `Campo::de_mapa` deja de devolver `None` con el Malecón.

- [x] **Step 1: Rayos.** Agregar `malecon_rio` a los vectores de rayos contra el mundo de Node, con las piezas móviles por fuera. Falla, se porta y coincide.
- [x] **Step 2: Guion `maleconAPie`,** que falla: tres personas saltan del avión, recogen armas del botín, se disparan, y la zona se cierra hasta la segunda fase. Comprueba la ruta en diagonal, el botín de campo fuera del agua y los vehículos en `vehicleSpawns`.
- [x] **Step 3:** Portar las ramas: ruta del avión, `STORM_PHASES_LONG`, `stormStart`, `clampStormCenter`, botín de campo y vehículos. Coincide.
- [x] **Step 4:** Mutaciones: el 0,72 de la ruta del avión y el margen de 4 m de `limitPosition` en el botín.

### Task 2: El río y los carros

- [x] **Step 1: Guiones que fallan:** `maleconRio` (la corriente arrastra, alguien se ahoga y reaparece en el paseo con 100 de vida y el aviso «Rescatado…», y otro muere en el agua de un tiro y no reaparece) y `maleconCarros` (conducir por la avenida, caer al río y volcar).
- [x] **Step 2:** Portar el rescate de `swimming.js` y lo que falte de `vehicles.js`. Coinciden.
- [x] **Step 3:** Mutación: la condición `hp - dmg <= 0` del rescate.

### Task 3: Lo que se rompe y la fruta

**Interfaces:** Produces: `Sala::danar_arbol`, `Sala::danar_arboles_por_onda`, `Sala::danar_destruibles_por_onda`, `Sala::agarrar_fruta`, `Sala::crecer_fruta`.

- [x] **Step 1: Guion `maleconSeRompe`,** que falla: tumbar un árbol a bala, otro a machete y varios con una granada; romper el pabellón o un quiosco con C4; agarrar los tres racimos de un árbol, esperar a que crezca uno, y tumbar un árbol con fruta.
- [x] **Step 2:** Portar `damageMaleconTree`, sus dos ondas, `handlePickFruit`, `updateFruitTrees` y las listas de `game_started`. Coincide.
- [x] **Step 3:** Mutaciones: el 1,45 del alcance de la onda sobre los árboles y los 45 s de la fruta.

### Task 4: Las atracciones

**Interfaces:** Produces: `Sala::usar_atraccion(id, atraccion, accion, cabina)`, `Sala::llevar_en_atraccion(i, dt)`, `Sala::avisar_reloj()` y `estado_atracciones() -> Option<Value>`.

- [x] **Step 1: Guion `maleconRueda`,** que falla: dos personas suben a la misma cabina, una tercera no cabe, abren la puerta, una se baja; alguien muere a bordo; se rompe la rueda con gente adentro.
- [x] **Step 2: Guion `maleconPuente`,** que falla: subir y bajar el puente levadizo desde la caseta, con una persona y un carro encima, y dos órdenes en menos de 0,5 s (la segunda no cuenta). Con él, el carrusel: subirse solo al pararse encima y con la tecla.
- [x] **Step 3:** Portar `handleInteractAttraction`, `updatePlayerAttractionRide`, `syncAttractionClock`, `serializeAttractionState` y el reloj de `stepTick`, en su mismo lugar dentro del tick. Coinciden.
- [x] **Step 4:** Mutaciones: el medio segundo entre órdenes del puente y el orden entre `mover_reloj` y las entradas.

### Task 5: La malla del Malecón

- [x] **Step 1: Vectores que fallan:** `vectoresNav.mjs` agrega un trozo del Malecón (`maleconRegion`) con la boca del caño, y solo el SHA de la malla entera, detrás de `--malecon-entero` porque Node tarda más de medio minuto.
- [x] **Step 2:** Portar `maleconTerrainTriangles` y el recorte. El trozo coincide en malla, rutas y multitud; la malla entera, en su SHA.
- [x] **Step 3:** Medir en `--release` y anotar. Mutación: el paso de 2 m del muestreo.

### Task 6: Los bots

- [x] **Step 1: Guiones que fallan,** en `maleconScripts.mjs`, cada uno con y sin malla: `botsEnElMalecon` (caen en tierra, no en un recinto cerrado; pelean y toman carros), `botsAlAgua` (salen del río trepando, del andén del muro y del borde de un puente, y uno persigue a quien nada) y `botsConRio` (al volante, frenan o giran ante el agua).
- [x] **Step 2:** Portar `isEnclosed`, `isWetSpot`, `nearestDrySpot`, `findWaterExit`, `findSwimClimbOut`, `bridgeRimExit`, `riverLedgeExit`, `maleconDryGoal`, `maleconWaterExit`, `botVehicleWaterAhead` y sus usos en `updateBot`, con `dryGoal` y `waterExit` en `Memoria` y en `fila_memoria`. Coinciden.
- [x] **Step 3:** Mutaciones: los 60 de vida para perseguir a quien nada y el alcance de `isEnclosed`.

### Task 7: Partidas y servidor

- [x] **Step 1:** `maleconEntero`: una persona y ocho bots hasta que gana uno, en las tres dificultades, y otra partida seguida en el mismo mapa.
- [x] **Step 2:** `azarMalecon` con bots y vehículos: 10 semillas de 1.200 ticks, en pruebas de dos. Por fuera, 20 semillas de 3.000 ticks.
- [x] **Step 3: Pruebas que fallan** en `rustServidorPartidas` (un minuto de Malecón con bots que Node repite) y `rustServidor` (Equipos pasa a ser el modo que no se juega). `se_juega` acepta `malecon_rio`.
- [x] **Step 4:** Medir con `medirServidor.mjs --mapa malecon_rio --modo royale --personas 24` contra Node, y el tick al empezar: menos de 50 ms.
- [x] **Step 5: En el navegador,** con `?simwasm&protowasm`: salto, río, rueda, puente levadizo, un árbol tumbado y el final. Sin errores en la consola, y Node repite la grabación.

### Task 8: Cierre

- [x] CI: las dos pruebas nuevas, en su propia línea.
- [x] `docs/MIGRACION_RUST.md` («Fase 3e»), `CAMBIOS.md`, `CLAUDE.md` (servidor en Rust, `repetir` y «Sala en Rust»), `docs/PRUEBA_LAN_RUST.md` y la skill `cocora-rust-paridad`.
- [x] Comprobaciones: lint, tipos, pruebas de JS en grupos paralelos, `cargo fmt --check`, `clippy -D warnings`, `cargo test --locked`, WASM y todos los `--comprobar`.
- [x] Escribir el plan de la 3f (Equipos, Carrera de armas y Práctica) y pedir su aprobación.

## Riesgos

| Riesgo | Qué se hace |
|---|---|
| El reloj de atracciones se mueve en otro punto del tick y todo queda un paso corrido | `maleconPuente` va con gente encima, y la mutación del orden lo comprueba |
| Las pruebas tardan demasiado por el tamaño del mapa y la malla | Un solo mapa por archivo, malla por trozos y archivos separados para correrlos a la vez |
| `isEnclosed` da otra respuesta por un paso de física y cambia dónde cae un bot | Se compara primero solo, contra Node, en mil puntos del mapa |
| Un módulo del Valle pide azar en un mapa sin casas ni animales | El resumen cuenta las peticiones de azar: se ve en el primer tick |
