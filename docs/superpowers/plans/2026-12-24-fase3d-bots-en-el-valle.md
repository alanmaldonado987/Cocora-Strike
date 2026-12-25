# Fase 3d de la migración a Rust: bots en el Valle y el Valle en el servidor

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Que los bots jueguen el Valle en la sala de Rust igual que en Node en cada tick (saltar del avión, cruzar el río, pelear y conducir), y que el servidor de Rust ofrezca el Battle Royale del Valle.

**Architecture:** `cocora-bots` deja de depender de `Escenario` y construye la malla de cualquier `MapaJugable`. La IA que ya existe en `bots*.rs` recibe las ramas del Valle, y conducir va en un módulo nuevo. Al final, el hilo que ya construye las mallas en `cocora-server` arma también el mapa, y la sala lo recibe listo.

**Tech Stack:** Rust 1.100 y los crates de hoy, sin librerías nuevas; Node, `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md), «Fase 3c», «Fase 2d» (bots a pie) y el reparto de «Fase 3a». Plan anterior: [fase 3c](2026-12-24-fase3c-vehiculos.md).

## Antes de aprobar

- **Al terminar, el servidor de Rust ya ofrece el Valle** con personas, bots y vehículos. `npm start` sigue en Node: el cambio de servidor no es parte de esta fase.
- **Los bots solo manejan vehículos de tierra** (Hummer, moto y bicicleta). Así es en Node: nunca toman el helicóptero.
- **Las ramas de los bots propias del Malecón no entran** (salir del río trepando, no caer al agua): van en la 3e.
- **La sesión en la LAN no cambia:** sigue pendiente y no bloquea esta parte. Cuando se juegue, podrá incluir el Valle en el servidor de Rust.

Aprobar este plan aprueba solo la 3d. No incluye commits.

## Lo que ya se sabe

| Hallazgo | Consecuencia |
|---|---|
| La malla del Valle sale de 627.700 triángulos (204.800 del terreno y 42.290 cajas) y tarda 3,3 s en Node; las de los escenarios, menos de 1 s | Los vectores del Valle van con dos semillas, no cinco, y la partida empieza a menudo sin malla: los dos casos necesitan guion |
| Armar el Valle en Rust, con su mundo de rayos, tarda cerca de 0,28 s, y un tick dura 50 ms | Se arma por adelantado en el hilo de las mallas, como `prepareNextMap` en Node |
| `terreno()` y `caja()` de `geometria.rs` ya hacen lo que pide el Valle; los escalones y las celdas son los de `NAV_AGENT` | Falta aceptar `MapaJugable`; la geometría no cambia para los escenarios |
| `jumpDelay` se pide al azar del mapa (`rng`), dentro del mismo bucle que sienta a la gente en el avión | El orden de los participantes es parte de la prueba |
| En el aire, el bot no usa `stepPlayer`: `updateBot` lo mueve a pasos de tick con `stepCharacterPhysics` y `computeTargetDescentSpeed` | Es un puerto propio en `bots.rs`; `avion.rs` solo sirve para la salida |
| `cruce_del_rio` ya está portado (`fauna.rs`); `planear_viaje` solo gasta el azar de un mapa sin vehículos | Se reutiliza el primero y se completa el segundo |
| `getParticipantHeight` de quien va sentado (`SEATED_HEIGHT`, 1,45 m) no está portada | Entra aquí: los bots apuntan con ella |
| Los vehículos con conductor, el atropello y los asientos ya son iguales (3c) | Conducir es calcular la entrada y llamar a lo que ya existe |

## Global Constraints

- **Se trabaja en `dev-dairo`, en esta carpeta.** Sin worktrees, sin `push` y **sin commit** hasta que el usuario lo pida.
- **No se tocan `client/`, `server/` ni `shared/`.** Si aparece un error en JS, se anota y se porta igual.
- **Igualdad bit a bit.** Solo `cocora_math::js`; mismo orden de operaciones y mismas peticiones de azar. Ni los vectores ni las grabaciones se cambian para que una prueba pase.
- **Una función de la sala, un método de Rust,** en el módulo del mismo tema, con un `///` que nombra la de JS.
- **Prueba primero.** Cada guion falla antes de portar («los bots en el Valle»), comprueba que lo que quería sí pasó, y al final una mutación de control debe fallar en el sitio esperado.
- **Lo ya hecho no cambia.** Las nueve pruebas `salaRust*` siguen en verde al cerrar cada tarea.
- **Un campo nuevo de `bot.ai`** va en `Memoria` y en `fila_memoria`: el resumen de cada tick no lo trae, solo `--traza`.
- **`rust/cocora-math/tests/data/rng.txt` no se toca.**

## Review Focus

- La malla llega con los bots en el aire, conduciendo o en el río: pasan a usarla sin saltos ni quedarse quietos. (Task 3)
- Un bot expulsado del avión al final de la ruta elige dónde caer, y no el centro del mapa. (Task 2)
- El vehículo que un bot iba a tomar lo ocupa otro, explota o se vuelca antes de que llegue: desiste. (Task 4)
- La anfitriona cambia de mapa o de semilla mientras el Valle se arma: el mapa viejo se descarta y nunca se juega. (Task 6)
- Se empieza la partida antes de que el mapa esté listo: se arma en ese momento y la partida empieza igual. (Task 6)

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `rust/cocora-bots/src/geometria.rs` | Geometría y configuración de la malla para `MapaJugable` |
| `tools/rust/vectoresNav.mjs`, `rust/cocora-bots/tests/nav_paridad.rs` | El Valle en los vectores de navegación |
| `rust/cocora-sala/src/bots_aire.rs` (nuevo) | Salto, caída y dónde aterrizar |
| `rust/cocora-sala/src/bots_conducir.rs` (nuevo) | Buscar vehículo, subirse, conducir, atropellar y bajarse |
| `rust/cocora-sala/src/{bots,bots_ver,bots_tacticas,royale,vestibulo,jugador,resumen}.rs` | Las ramas del Valle de cada tema |
| `rust/cocora-server/src/{mallas,conexiones}.rs` | El mapa y la malla en el mismo hilo, y entregarlos a la sala |
| `test/helpers/botValleScripts.mjs`, `test/salaRustBotsValle.test.js` (nuevos) | Guiones y pruebas |

---

### Task 1: La malla del Valle

**Interfaces:**
- Consumes: `MapaJugable` (`cocora-sim`), `Navegacion::construir`.
- Produces: `Navegacion::construir(mapa: &MapaJugable) -> Option<Navegacion>`, `geometria(mapa: &MapaJugable)` y `configuracion(mapa: &MapaJugable)`.

- [x] **Step 1: Vectores que fallan.** `vectoresNav.mjs` agrega `cocora` con las semillas 7 y 202699: geometría, malla, 300 rutas y 2.000 ticks de multitud. El script completo debe seguir por debajo de un minuto.
- [x] **Step 2:** Portar. Los vectores de los escenarios no cambian y los del Valle coinciden.
- [x] **Step 3:** Medir en `--release` cuánto tarda la malla del Valle y anotarlo. Mutación: el `noNav` de los colisionadores.

### Task 2: Del avión al suelo

**Interfaces:**
- Consumes: `Sala::levantarse` (`avion.rs`), `caminar`.
- Produces: `Memoria::{salto_en: f64, destino: Option<[f64; 2]>}`; `Sala::{bot_en_el_aire(i), elegir_aterrizaje(i) -> [f64; 2]}`.

- [x] **Step 1: Guion `botsSaltan`,** que falla: una persona y ocho bots, sin malla. Comprueba que los ocho saltan en ticks distintos, que alguno sale expulsado al final de la ruta y que todos llegan a tierra sin caer en el agua.
- [x] **Step 2:** Quitar `NoEntra("los bots en el Valle")`, pedir `jumpDelay` en el bucle de `startGame` y portar `pickBotLandingPoint` y las ramas `PLANE`, `SKYDIVING` y `PARACHUTING` de `updateBot`.
- [x] **Step 3:** Coincide. Mutación: el `0.85` de la velocidad horizontal.

### Task 3: A pie por el Valle

**Interfaces:**
- Consumes: `cruce_del_rio`, `Navegacion` de la Task 1.
- Produces: `Jugador::alto()` con `SEATED_HEIGHT`; `Sala::adonde_va` con el cruce del río en cada destino.

- [x] **Step 1: Guiones que fallan,** cada uno sin malla, con ella desde el principio y con ella a mitad de partida (`navFrom`):
  - `botsEnElRio`: cruzan por los puentes, uno cae al agua, nada y sale antes de ahogarse; con los dos puentes rotos, también.
  - `botsEnElValle`: abren casas, saquean regalos y paquetes, les pegan los animales y huyen de la zona, en las tres dificultades.
  - `botsContraVehiculos`: disparan a quien va en la moto, a quien va protegido en el Hummer y a quien baja en paracaídas.
- [x] **Step 2:** Portar las ramas que falten. Los tres coinciden.
- [x] **Step 3:** Mutaciones: el aliento menor de 55 que lo manda a la orilla, y `SEATED_HEIGHT`.

### Task 4: Conducir

**Interfaces:**
- Consumes: `Sala::{subir, bajar, tras_el_paso}` (3c), `rodear`.
- Produces: `Memoria::viaje: Option<Viaje>`; `Sala::{vehiculo_libre, planear_viaje, ir_por_el_vehiculo, dejar_el_vehiculo, conducir_bot}`.

- [x] **Step 1: Guion `botsConducen`,** que falla. Comprueba que un bot toma un vehículo, llega y se baja; que otro se atasca, retrocede y desiste a la cuarta; que uno pierde el vehículo porque alguien lo ocupó antes, y que uno de pasajero se baja.
- [x] **Step 2: Guion `botsAtropellan`,** en difícil y normal: un bot embiste a una persona a pie, y otro se baja a pelear.
- [x] **Step 3:** Portar `findFreeVehicle`, `botPlanVehicleTrip` completo, `botSeekVehicle`, `botLeaveVehicle` y `updateBotDriving`, con `Viaje` en `fila_memoria`.
- [x] **Step 4:** Coinciden. Mutaciones: los 75 m del viaje mínimo y el 0,6 de atropellar en difícil.

### Task 5: Partidas completas

- [x] **Step 1:** `valleConBots`: una persona y ocho bots, desde el avión hasta que gana uno, en las tres dificultades, con la malla llegando a los 3 s.
- [x] **Step 2:** `valleSinPersonas`: cae la persona, gana un bot y la sala vuelve sola.
- [x] **Step 3:** `azarValle` con bots: 10 semillas de 1.200 ticks, en pruebas de dos semillas para correrlas a la vez.
- [x] **Step 4:** Por fuera de las pruebas, 20 semillas más de 3.000 ticks. Medir el tick con `repetir`, contra Node, y anotarlo.

### Task 6: El Valle en el servidor

**Interfaces:**
- Consumes: `mallas::abrir_taller`, `Campo::de_mapa`.
- Produces: `Preparado { mapa: Mapa, campo: Option<Campo<MapaJugable>>, navegacion: Option<Navegacion> }`, que el taller entrega en dos partes (el campo apenas está listo y la malla después); `Sala::campo_listo: Option<(Mapa, Campo<MapaJugable>)>`, que `armar_mapa` usa si es el de la partida.

- [x] **Step 1: Pruebas que fallan** en `rustServidorPartidas`: una partida del Valle con bots se juega un minuto y Node la repite sin diferencias; al cambiar de mapa en la sala, se juega el nuevo; y al empezar antes de que el mapa esté listo, la partida empieza.
- [x] **Step 2:** `se_juega` acepta el Valle, y el taller arma mapa y malla. El Malecón y los demás modos siguen con su aviso en el chat.
- [x] **Step 3:** El tick más largo al empezar el Valle con el mapa listo: menos de 50 ms. Medirlo con `medirServidor.mjs --mapa cocora --modo royale`, 24 personas y 8 bots, contra Node (un servidor a la vez, ~1 min).
- [x] **Step 4: En el navegador,** con `?simwasm&protowasm`: una partida del Valle contra bots en el servidor de Rust, con salto, vehículo y final. Sin errores en la consola ni pasos que caigan a JavaScript, y Node repite la grabación.

### Task 7: Cierre

- [x] CI: `salaRustBotsValle` junto a las otras `salaRust*`.
- [x] `docs/MIGRACION_RUST.md` («Fase 3d»), `CAMBIOS.md`, `CLAUDE.md` (la fila del servidor en Rust y la de `repetir`), `docs/PRUEBA_LAN_RUST.md` si la sesión puede incluir el Valle, y la skill `cocora-rust-paridad`.
- [x] Comprobaciones: lint, tipos, las pruebas de JS en grupos paralelos, `cargo fmt --check`, `clippy -D warnings`, `cargo test --locked`, WASM y todos los `--comprobar`.
- [x] Escribir el plan de la 3e (el Gran Malecón) y pedir su aprobación.

## Lo que cambió al hacerlo

- **Tres casos de los guiones no se pueden provocar** en una partida de verdad: el bot expulsado al final de la ruta, el que va de pasajero y el de menos de 55 de aire. Se portaron igual; quedan en «Lo que hay que saber» de la Fase 3d.
- **Tampoco se vio** que alguien le gane el vehículo a un bot, ni que uno desista tras cuatro atascos: antes lo baja el límite de seis segundos sin avanzar.
- **La mutación del aliento** se cambió por la velocidad de nado, que sí se ejercita. La de los 75 m se hizo con 100 m: en 24 semillas ningún viaje cayó entre 75 y 80 m.
- **Las semillas al azar** van en un archivo aparte (`salaRustBotsValleAzar`), para que corran a la vez.

## Riesgos

| Riesgo | Qué se hace |
|---|---|
| Recast da otra malla en un mapa con muchas más cajas | La Task 1 va primero y compara la malla entera antes de tocar la IA |
| Un bot toma otra decisión por una petición de azar de más, y la diferencia aparece mucho después | `fila_memoria` en `--traza` dice el primer campo distinto de su memoria |
| Los guiones dependen de lo que decidan los bots | Cada guion comprueba lo que quería ver y se busca una semilla donde pase; nunca se obliga al bot desde el guion |
| Las pruebas del Valle con malla suman 3 s cada una en Node | Los guiones de un mismo mapa y semilla comparten la malla dentro del archivo |
| El mapa armado por adelantado no es el que se juega | Lleva su mapa y su semilla, y `armar_mapa` solo lo usa si coinciden |
