# Fase 2d de la migración a Rust: bots a pie

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** La sala de Rust rellena los huecos con bots y repite grabaciones de Resurgimiento con bots, en Pueblo atómico y Carguero, con el mismo estado y los mismos avisos en cada tick.

**Architecture:** Un crate nuevo, `cocora-bots`, lleva la navegación: el C++ de Recast que hoy está en `cocora-recast-paridad`, la geometría de la malla y la multitud. La IA va en `cocora-sala`, en módulos `bots*.rs`, porque cambia la sala igual que los demás métodos. Se prueba como en la 2c: guiones grabados en Node, `repetir` y comparación tick a tick.

**Tech Stack:** Rust 1.100, los crates de las fases 1 a 2c, Recast nativo con `cc` (ya en el repositorio), Node, `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): «Fase 2a» (Recast), «Fase 2c» (lo que hay que saber para la 2d) y «Paridad y pruebas».

## Antes de aprobar

1. **`server/` cambia en una sola cosa: la traza.** Con `--traza`, `stateRows` mostrará también la memoria de cada bot (`ai`) y su agente. Sin eso, un bot que decide mal se ve varios segundos después, cuando ya caminó a otro lado. No entra en el resumen de cada tick ni cambia la versión de las grabaciones.
2. **La malla no se graba: se construye en Rust.** La grabación ya dice en qué tick estuvo lista en vivo, y Rust la usa desde ese mismo tick. La 2a demostró que sale igual byte a byte.
3. **Solo los dos escenarios.** Las ramas de los bots para el Malecón, el agua, los vehículos y el avión pasan a la fase 3, con sus mapas y modos.
4. **Un error en la IA de un bot no detiene el tick en Node.** El servidor lo registra y sigue. Si una grabación trae uno, `repetir` se detiene y lo dice: no se imita un error a mitad de camino.

## Qué entra y qué no

Se midió qué corre en 3.000 ticks por mapa con cuatro personas y cuatro bots: unas 1.200 líneas de bots y navegación.

| Entra | Archivos | Líneas que corren |
|---|---|---|
| Decidir, moverse, disparar | `room/bots.js` | 772 |
| Cubrirse, esquivar granadas, curarse, escudo | `room/botTactics.js` | 132 |
| Qué botín le sirve y cuándo desiste | `room/botLoot.js` | 25 |
| Ruta por esquinas | `room/botNav.js`, `computeNavPath` de `nav/navService.js` | 37 |
| Multitud | `nav/botCrowd.js` | 122 |
| Geometría de la malla | `nav/navGeometry.js`, sin el Malecón ni las edificaciones del Valle | 100 |

También entran las ramas `isBot` de lo ya portado: relleno de bandos (`prepareTeamRoster`, `addBot`), reaparición, botín al pasar, `botTeamGoal`, puertas que abre o patea, granadas de bot, aturdimiento y la alerta por un disparo cercano.

No entra: vehículos (`botPlanVehicleTrip`, `updateBotDriving`…), avión y paracaídas, abatidos y revivir, agua, Malecón, drones y el hilo aparte para construir la malla (2e, con `spawn_blocking`).

**Velocidad de referencia en Node,** con cuatro personas y cuatro bots, incluidos los rayos y el `world_tick`: 1,0 ms por tick en Pueblo atómico (p99 1,6) y 2,4 ms en el Carguero (p99 4,0).

## Global Constraints

- **Se trabaja en `dev-dairo`, en esta carpeta.** Sin worktrees, sin `push` y **sin commit** hasta que el usuario lo pida.
- **De `server/` solo cambia la traza (Task 1).** No se toca `client/` ni `shared/`. Si aparece un error en JS, se anota y se porta igual.
- **Igualdad bit a bit.** Solo `cocora_math::js`; mismas peticiones de azar, en el mismo orden. Ojo con las que dependen de un `&&`: `this.random() < 0.2` solo gasta azar si lo anterior se cumple.
- **`Float32Array` se guarda con `as f32`.** Las posiciones entran a Recast en `f32` y vuelven a `f64` al leerlas.
- **El orden es parte del estado.** `IndexMap` con `shift_remove`. Los agentes de la multitud ocupan el primer puesto libre, así que importa en qué orden entran y salen.
- **Un método de la sala, un método de Rust,** en el módulo del mismo tema, con un comentario `///` que nombra el de JS.
- **Primero el guion y la prueba en rojo;** al final de cada tarea, una mutación de control.
- **Entorno.** `export PATH="$HOME/.cargo/bin:$PATH"`, nunca dos `cargo` a la vez, y `rust/cocora-math/tests/data/rng.txt` no se agrega.

## Review Focus

- **La malla queda lista a mitad de la partida.** Los bots andan primero sin ella y cambian a la multitud en ese tick. Prueba: Task 4.
- **Un bot que se va o muere con su agente en la multitud,** y otro que ocupa ese puesto. Prueba: Task 4.
- **Un bot parado sobre una pila que cae,** o empujado fuera de la malla: el agente se teletransporta o se suelta. Prueba: Task 6.
- **Botín que aparece mientras un bot recorre el botín:** abre un regalo al pasar y lo que sale se visita en el mismo recorrido. Quedó pendiente en la 2c. Prueba: Task 3.
- **Segunda partida en el otro mapa:** malla y multitud nuevas, sin restos de la anterior. Prueba: Task 7.

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `rust/cocora-bots/src/recast.rs`, `recast/`, `puente/`, `build.rs` | Recast nativo, movido desde `cocora-recast-paridad` |
| `rust/cocora-bots/src/geometria.rs` | `buildNavGeometry` y `buildNavConfig` |
| `rust/cocora-bots/src/ruta.rs` | `computeNavPath`, `nextNavWaypoint`, `isFinalNavLeg` |
| `rust/cocora-bots/src/multitud.rs` | `BotCrowd` |
| `rust/cocora-recast-paridad/` | Queda solo la comparación con las escenas; depende de `cocora-bots` |
| `rust/cocora-sala/src/bots.rs` | `updateBot` y la memoria de cada bot (`Mente`) |
| `rust/cocora-sala/src/bots_ver.rs` | `canBotSeeTarget`, bigotes, bordes y salto |
| `rust/cocora-sala/src/bots_tacticas.rs` | `botTactics.js` a pie y `botLoot.js` |
| `test/helpers/resurgenceScripts.mjs` | Guiones con bots |
| `test/salaRustBots.test.js` | Graba, repite y compara; se salta sin el binario |

---

### Task 1: Grabar con bots y verlos en la traza

**Files:** Modify `server/recording/stateDigest.js` (solo la traza), `tools/replay/replayMatch.mjs`, `test/helpers/{scriptedMatch,salaRust}.mjs`, `test/stateDigest.test.js`.

**Interfaces:**
- Produces: `recordScriptedMatch(dir, { …, nav: 'no' | 'lista' | <tick> })`, que construye la malla de verdad y la entrega en ese tick; `traceRows(room)`, que es `stateRows` más `bots: [{ id, ai, agente }]`, para `--traza`.

- [x] Pruebas que fallan: una grabación con `nav: 40` marca la malla lista desde el tick 40 y Node la repite igual; la traza trae la memoria de los bots; el resumen de un tick no cambia.
- [x] Implementar. `replayMatch`, `replayRust`, `salaRust` y `stateDigest` siguen en verde.

### Task 2: Malla, rutas y multitud

**Files:** Create `rust/cocora-bots/`; modify `rust/cocora-recast-paridad/`, `tools/rust/escenaRecast.mjs`; create `tools/rust/vectoresNav.mjs`.

**Interfaces:**
- Produces: `geometria(mapa: &Escenario) -> (Vec<f32>, Vec<u32>)`; `Navegacion::construir(mapa) -> Navegacion`; `Navegacion::ruta(&mut self, desde, hasta) -> Option<Vec<[f64; 3]>>`; `MultitudBots::{guiar, avanzar, soltar}` con los mismos argumentos que `steer`, `update` y `remove`.

- [x] Vectores de Node: SHA-256 de posiciones, índices y malla exportada de los dos escenarios en cinco semillas; 300 rutas; y 2.000 ticks de `BotCrowd` con 8 bots que se bloquean, se van y son empujados.
- [x] Mover Recast a `cocora-bots` sin cambiar un byte del C++. `cocora-recast-paridad` sigue dando las siete escenas iguales.
- [x] Portar. Mutaciones: el orden de los vértices de una caja y `CROWD_STUCK_TICKS`.

### Task 3: Bots que entran, andan y recogen, sin malla

**Files:** `equipos.rs`, `vestibulo.rs`, `botin.rs`, `puertas.rs`, `bots.rs`, `bots_ver.rs`, `bots_tacticas.rs`.

- [x] Guion `bots_sin_malla`: dos personas quietas en su base y seis bots con `nav: 'no'`; 1.600 ticks por mapa y con las armas `assault_rifle` y `all`.
- [x] Portar el relleno de bandos, `updateBot` hasta el movimiento, `steerWithWhiskers`, el sondeo de bordes, el salto, «atascado», botín, puertas y `botGivesUpOn`.
- [x] Coincide en los dos mapas. Mutaciones: recorrer una copia del botín (pendiente de la 2c) y el orden de los bigotes.

### Task 4: Bots con malla

**Files:** `bots.rs`, `sala.rs`, `grabacion.rs`, `bin/repetir.rs`.

- [x] Guion `bots_con_malla`: malla en el tick 60; en el Carguero, un bot sube y baja entre pisos; una persona se atraviesa en un pasillo; un bot muere y otro ocupa su puesto.
- [x] `repetir` construye la malla del mapa al empezar y la entrega en el tick que dice la grabación. Portar `botCrowdFor`, `updateBotCrowd` y la rama con malla de `updateBot`.
- [x] Coincide en los dos mapas. Mutación: entregar la malla un tick después.

### Task 5: Bots que ven, disparan y se cubren

**Files:** `bots.rs`, `bots_ver.rs`, `bots_tacticas.rs`, `combate.rs`, `balas.rs`.

- [x] Guion `bots_en_pelea`: cuatro contra cuatro con dos personas que pelean, en las tres dificultades; 2.400 ticks por mapa.
- [x] Portar la visión escalonada, humo de por medio, puntería con adelanto y caída, ráfagas, M2 emplazada, cobertura, curas, escudo, deslizamiento en difícil, la alerta por disparo y el cambio de arma sin munición.
- [x] Coincide en los dos mapas y las tres dificultades. Mutaciones: `reactionMs` y el error de puntería.

### Task 6: Bots con explosivos

**Files:** `bots.rs`, `bots_tacticas.rs`, `explosivos.rs`, `colocados.rs`.

- [x] Guion `bots_con_explosivos`: granadas a un enemigo escondido, C4 con su mecha de bot, cohetes y Javelin de bot, esquivar una granada, aturdidos, y una pila que cae con un bot encima.
- [x] Portar `maybeThrowBotGrenade`, `botDodgeExplosives`, `botCanThrow` y las ramas de bot de los explosivos.
- [x] Coincide en los dos mapas. Mutación: `BOT_THROW_COOLDOWN_MS`.

### Task 7: Partida completa, azar y cierre

- [x] Guion `completa_con_bots`: 5 minutos con relleno, final, y otra partida en el otro mapa. Guion `azar` con relleno de bots: 10 semillas de 1.200 ticks por mapa.
- [x] Medir un tick frente a Node con cuatro personas y cuatro bots, y la construcción de la malla (0,2 s en el Carguero y 1,0 s en Pueblo atómico en la 2a).
- [x] CI: compilar y correr `salaRustBots`; rutas de `server/nav/**`.
- [x] `docs/MIGRACION_RUST.md`, `CAMBIOS.md`, filas de `CLAUDE.md` para los archivos de bots y navegación, y las skills `cocora-rust-paridad` y `cocora-desarrollo`.
- [x] Todas las comprobaciones: lint, tipos, pruebas de JS, `cargo fmt`, `clippy`, `cargo test`, WASM y todos los `--comprobar`.
- [x] Escribir el plan de la 2e (`cocora-server` con Socket.IO) y pedir su aprobación.
