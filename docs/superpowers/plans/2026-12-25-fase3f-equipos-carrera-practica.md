# Fase 3f de la migración a Rust: Equipos, Carrera de armas y Práctica

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la sala de Rust juegue los tres modos que faltan, igual que Node en cada tick, y que el servidor de Rust los ofrezca.

**Architecture:** Los tres modos se apoyan en lo que ya juega la sala. Equipos y Carrera de armas usan la misma partida por bandos del Resurgimiento (`teamMatch` con otro `kind`), y Práctica es un Battle Royale sin bots, sin tormenta y sin final. Lo nuevo va en cuatro módulos: `rondas.rs`, `abatidos.rs`, `carrera.rs` y `practica.rs`.

**Tech Stack:** Rust 1.100 y los crates de hoy, sin librerías nuevas; Node, `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md), «Fase 2c» (Resurgimiento), «Fase 3a» (reparto) y «Fase 3e». Plan anterior: [fase 3e](2026-12-25-fase3e-gran-malecon.md).

## Antes de aprobar

- **Al terminar, el servidor de Rust juega todos los modos y los cuatro mapas.** `npm start` sigue en Node; el cambio es de la fase 5.
- **El campo de pruebas (`campo`) no entra.** Se queda solo en Node, como se acordó en la 2a y en la 3a. En Rust, quien lo pida recibe el aviso en el chat.
- **Los errores de Node se copian, no se arreglan.** Los que aparezcan van a Pendientes de `CAMBIOS.md`.
- **Queda después la 3g:** panel de administración, carga con 30 personas y la sesión en la LAN.

Aprobar este plan aprueba solo la 3f. No incluye commits.

## Lo que ya se sabe

| Hallazgo | Consecuencia |
|---|---|
| `equipos.rs` ya reparte bandos, pone a cada quien en su base (`resetForTeamRound`), arma según la opción, filtra el botín y clasifica | Equipos solo agrega lo de las rondas |
| `cocora-rules` ya tiene las fases de la zona por equipos, el ganador por tiempo, el reparto de bandos y la distancia de la mano al revivir (`revivir.rs`) | Son reglas probadas; falta quien las llame |
| De Carrera de armas solo está la configuración (`carrera.rs`) | Faltan cuatro reglas puras: orden, arma del nivel, baja que gana y clasificación |
| El abatido ya se mueve en `cocora-sim` (`shared/downed.js`) y ya se ve en el resumen; en la instantánea va fijo en 0 | La sala debe dejarlo caer, desangrar, revivir y mandarlo |
| `BLOCKED_WHILE_DOWNED` se revisa en `server/connections.js`, antes de la sala | Va en `cocora-server`; una grabación no lo comprueba |
| En Resurgimiento, `revive` es siempre falso | Todo lo de abatidos es código nuevo para la sala |
| Equipos se juega en los cuatro mapas, con vehículos, fauna, puentes y avión opcionales, y en cada ronda se repone todo | `findTeamBases` tiene una rama para el Malecón, y el avión, una ruta sobre la zona |
| Los muñecos son participantes con `isDummy` y vida infinita. Unas 30 condiciones del servidor los nombran | Es lo más fácil de olvidar: se repasan una por una |
| `team_revive`, `practice_dummies_here`, `dev_spawn_vehicle` y `dev_teleport` llegan hoy a la sala y se ignoran, porque en estos modos Node tampoco hace nada | Pasan a tener su método |
| El resumen de cada tick ya trae el marcador y los abatidos | Las grabaciones siguen en versión 5 |

## Global Constraints

- Igualdad bit a bit con Node en cada tick: mismo estado, mismos avisos y las mismas peticiones de azar en el mismo orden. No se cambian vectores ni grabaciones para que pasen.
- Solo `cocora_math::js` para matemáticas. Identificadores en español, con `///` que nombra la función de JS.
- `quantize` es `cuantizar` y `Math.round(v * k) / k` es `redondear`: no son lo mismo en un empate.
- No se toca `client/`, `server/` ni `shared/`.
- Lo que la sala no juega devuelve `NoEntra`, nunca en silencio.
- Cada guion comprueba que lo que quería sí pasó, y cada tarea termina con una mutación de control que falla en el sitio esperado y se restaura.
- Las grabaciones tienen nombres de personas: no van a git ni al CI.

## Review Focus

- Quien revive muere, se desconecta, se aleja o empieza a curarse a mitad: el otro sigue abatido y su reloj vuelve a correr. (Task 2)
- El último en pie de un bando cae mientras otros están abatidos: la ronda termina una sola vez. (Task 2)
- Alguien va en un vehículo, en la rueda o abatido cuando empieza la ronda siguiente: aparece en su base, sano y a pie. (Task 3)
- La baja que gana la Carrera de armas ocurre en el mismo tick en que se acaba el tiempo o en que mueren los dos. (Task 5)
- En Práctica, un muñeco no cuenta para el final, la zona, los bots ni los puestos, y no deja caja. (Task 6)

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `rust/cocora-sala/src/rondas.rs` (nuevo) | Empezar, zona, reloj, pausa, fin de ronda y de partida de Equipos |
| `rust/cocora-sala/src/abatidos.rs` (nuevo) | Caer, arrastrarse, desangrarse y revivir |
| `rust/cocora-sala/src/carrera.rs` (nuevo), `rust/cocora-rules/src/carrera.rs` | Carrera de armas: partida y reglas |
| `rust/cocora-sala/src/practica.rs` (nuevo) | Muñecos, arsenal, vehículos de la consola y teletransporte |
| `rust/cocora-sala/src/{equipos,combate,botin,tormenta,paquetes,vehiculos,bots,instantanea,sala,vestibulo}.rs` | Las ramas de cada modo |
| `rust/cocora-server/src/conexiones.rs` | Mensajes bloqueados al estar abatido y el aviso del campo de pruebas |
| `test/helpers/{teamScripts,gunGameScripts,practiceScripts}.mjs` (nuevos) | Guiones |
| `test/{salaRustEquipos,salaRustEquiposPartidas,salaRustCarrera,salaRustPractica}.test.js` (nuevos) | Pruebas |

---

### Task 1: Una ronda de Equipos

- [x] **Step 1: Prueba que falla.** `equiposRonda` en Pueblo atómico: dos por bando, sin revivir; gana uno por bajas, otra ronda acaba por tiempo y otra empata. Comprueba `team_round_over` con los tres motivos y el marcador.
- [x] **Step 2:** `startTeamMatch`, `startTeamRound`, `createTeamZone`, `updateTeamMatch`, `checkTeamRound`, `endTeamRound`, `finishTeamMatch` y `serializeTeamMatch`. El fuego amigo, apagado y encendido, y las cuatro opciones de armas (`loot`, `all`, una sola y machete).
- [x] **Step 3:** La zona que se cierra por tramos y la fija, con quien se queda por fuera.
- [x] **Step 4: Mutación:** la pausa entre rondas (`ROUND_INTERMISSION_MS`).

### Task 2: Abatidos y revivir

- [x] **Step 1: Prueba que falla.** `equiposAbatidos`: alguien cae, se arrastra y lo levantan; otro se desangra; otro muere rematado; a otro dejan de revivirlo por alejarse, por morir y por desconectarse; uno cae de un vehículo y otro en agua honda.
- [x] **Step 2:** `knockDown`, `updateDowned`, `canRevive`, `startRevive`, `cancelRevive`, `updateRevives`, `updateReviveShift` (también en el historial del rebobinado) y `reviveParticipant`. La instantánea manda `downed` y `reviving` de verdad.
- [x] **Step 3:** Lo que no puede hacer un abatido, en `cocora-server`, con su prueba en `rustServidor`.
- [x] **Step 4: Mutación:** el tiempo que se suma mientras lo reviven y el alcance (`REVIVE_RANGE`).

### Task 3: Equipos en los mapas grandes

- [x] **Step 1: Prueba que falla.** `equiposEnElMapa` en el Valle y en el Malecón: con avión, vehículos, fauna, botín y un puente que cae, y dos rondas seguidas. Comprueba que la segunda empieza con todo repuesto.
- [x] **Step 2:** `findTeamBases` con sus dos ramas, comparada sola contra Node en 200 semillas por mapa; `teamZoneForMap`; la ruta del avión sobre la zona, y `spawnZoneLoot`.
- [x] **Step 3: Mutación:** la altura que prefieren las bases (6 m).

### Task 4: Los bots en Equipos

- [x] **Step 1: Prueba que falla.** `equiposConBots`: bandos rellenos con bots, en las tres dificultades; reviven a un compañero en tierra, uno junto al agua y desisten de otro. Se buscan semillas donde pase; lo que no pase en ninguna se prueba en Rust con valores de Node.
- [x] **Step 2:** El resto de `botTeamGoal` (revivir, orilla, espera y abandono), `reviveSpotFor` y `reviveStepSwims`. Los campos nuevos de `bot.ai`, en `Memoria` y `fila_memoria`.
- [x] **Step 3: Mutación:** la distancia a la que empiezan a revivir (`BOT_REVIVE_START_M`).

### Task 5: Carrera de armas

- [x] **Step 1:** Las cuatro reglas puras en `cocora-rules`, con sus vectores en `vectoresReglas.mjs`.
- [x] **Step 2: Prueba que falla.** `carreraCompleta` en los dos escenarios: subir de nivel con cada arma, ganar con el machete, ganar por tiempo, una muerte propia que no cambia el nivel y alguien que se va.
- [x] **Step 3:** `startGunGame`, `applyGunGameLoadout`, `gunGameLevelUp`, `onGunGameDeath`, `updateGunGame`, `finishGunGame` y `serializeGunGame`; sin botín, cajas ni drones, y la reaparición del Resurgimiento.
- [x] **Step 4:** Con bots, que cazan al más cercano. **Mutación:** el desempate de la clasificación.

### Task 6: Práctica

- [x] **Step 1: Prueba que falla.** `practica` en los cuatro mapas, con una y con dos personas: avión o suelo, muñecos que aparecen al aterrizar y se traen, daño a un muñeco, munición y curas que no se acaban, paquete aéreo temprano, `carro <tipo>` hasta pasar el tope, `ir`, y la zona quieta.
- [x] **Step 2:** `practica.rs` y las ramas de `isDummy` y `practice`, repasadas una por una con la búsqueda de esas palabras en `server/`.
- [x] **Step 3: Mutación:** contar los muñecos en `checkWinCondition`.

### Task 7: Partidas y servidor

- [x] **Step 1:** Una partida entera de Equipos por mapa con ocho bots, y una de Carrera por escenario. `azar` con los tres modos: 10 semillas de 1.200 ticks cada uno, en pruebas de dos. Por fuera, 20 semillas de 3.000 ticks por modo.
- [x] **Step 2: Pruebas que fallan** en `rustServidorPartidas` (un minuto de cada modo que Node repite) y `rustServidor` (el campo de pruebas queda como lo único que no se juega). `se_juega` acepta los tres modos.
- [x] **Step 3:** Pasar de un modo a otro en la misma sala, sin que quede nada del anterior.
- [x] **Step 4: En el navegador,** con `?simwasm&protowasm`: una ronda de Equipos con alguien abatido, una Carrera de armas y la Práctica con su consola. Sin errores en la consola, y Node repite las grabaciones.

### Task 8: Cierre

- [x] CI: las pruebas nuevas, en su propia línea.
- [x] `docs/MIGRACION_RUST.md` («Fase 3f»), `CAMBIOS.md`, `CLAUDE.md`, `docs/PRUEBA_LAN_RUST.md` y la skill `cocora-rust-paridad`.
- [x] Comprobaciones: lint, tipos, pruebas de JS en grupos paralelos, `cargo fmt --check`, `clippy -D warnings`, `cargo test --locked`, WASM y todos los `--comprobar`.
- [x] Escribir el plan de la 3g y pedir su aprobación.

## Riesgos

| Riesgo | Qué se hace |
|---|---|
| Una condición de `isDummy`, `practice` o `kind` se queda sin portar y ningún guion pasa por ahí | La lista sale de buscar esas palabras en `server/`, y cada una se marca con el guion que la cubre |
| El orden entre morir, abatir, terminar la ronda y avisar | `equiposAbatidos` junta dos cosas en el mismo tick, y se comparan los avisos uno a uno |
| Los guiones de Equipos tardan demasiado en los mapas grandes | Rondas cortas y archivos separados, para correrlos a la vez |
