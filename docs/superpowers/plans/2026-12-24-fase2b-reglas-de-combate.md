# Fase 2b de la migración a Rust: reglas de combate sin sala

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tener en Rust, iguales bit a bit, las reglas de `shared/` que la sala de la 2c va a usar: datos de armas, disparo, balas, impactos, protecciones, granadas, cajas y Resurgimiento, más los rayos contra el mapa.

**Architecture:** Dos crates nuevos. `cocora-rayos` arma el mundo de Rapier de un mapa y responde los rayos; es nativo y aparte, para que Rapier no entre al WASM del cliente. `cocora-rules` lleva las reglas, sin saber de salas ni de red, y pide los rayos por un trait. Los datos se hornean desde `shared/`; los resultados se comparan con vectores de Node, como en la fase 1.

**Tech Stack:** Rust 1.100, `rapier3d` 0.36.1 con `enhanced-determinism` (la de `cocora-rapier-paridad`), Node, `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): «Fase 2a» (reparto), «Fase 2 · Resurgimiento en Rust» y «Paridad y pruebas».

## Antes de aprobar

1. **La sesión en la LAN sigue pendiente.** Decide si la migración continúa, y desde aquí el trabajo ya solo sirve si continúa. Lo recomendable es jugarla antes; el plan no lo exige.
2. **Aparece trabajo que el reparto no contaba:** los rayos. Balas, granadas y visión pasan por el mundo de Rapier (`rapierWorld.js`), y en Rust solo se había probado con mundos exportados desde Node, no armados allí.
3. **Pueblo y Carguero no tienen edificaciones de malla** (`eraStructures: []`). Su mundo es terreno, cajas y cilindros. Las mallas del Valle y el Malecón, y los tramos de los puentes, quedan para la fase 3.

## Qué entra y qué no

| Entra | Módulo de `shared/` | Lo usa en la sala |
|---|---|---|
| Datos | `WEAPONS`, `EXPLOSIVES`, `BALLISTICS_CONFIG`, `BLAST_ENV_CONFIG`, `HEAL_CONFIG`, `ARMING_CONFIG`, `FALL_DAMAGE_CONFIG`, `LOOT_TYPES` y estados de `config.js`; `weaponVariants.js` | Todo |
| Rayos | `physics/rapierWorld.js`, `physics/raycast.js` (sin `raycastLegacy`) | Balas, explosiones, botín, reaparición |
| Disparo | `fireModes.js` (`shotCadenceOk`, `noteShot`, `triangleDirs`, `shotRounds`), `spread.js`, `ballistics.js`, `suppressor.js` | `combat.js` |
| Balas | `bulletSim.js` | `bullets.js` |
| Impactos | `hitbox.js` | `combat.js`, `lagCompensation.js` |
| Protección | `armor.js`, `shield.js` | `combat.js` |
| Lanzables | `grenade.js`, `heavyFlight.js`, `placedExplosives.js` | `explosives.js`, `placedExplosives.js` |
| Inventario | `weaponGroups.js`, `crate.js`, `reloadPlan.js`, `sights.js` (miras compatibles) | `loot.js`, `playerActions.js` |
| Modos | `teamMode.js`, `resurgenceMode.js`, `revive.js` | `teams.js`, `resurgence.js` |

No entra: lo que solo usa el cliente (`stepBurstTrigger`, `cancelBurst`, `computeBulletPath`, `recoil.js`, `weaponStats.js`, zoom de las miras), `gunGameMode.js` (la sala de Rust no ofrece Carrera de armas en la fase 2), los drones, `buildAirdropContents` (fase 3) y `loadout.js` y el resto de validación (2e). `spatial.js`, `cover.js` y `downed.js` ya tienen puerto.

## Global Constraints

- **Se trabaja en `dev-dairo`, en esta carpeta.** Sin worktrees, sin `push` y **sin commit** hasta que el usuario lo pida.
- **El juego no cambia.** No se toca `client/`, `server/` ni el comportamiento de `shared/`. Si aparece un error en JS, se anota y se porta igual.
- **Igualdad bit a bit.** Solo `cocora_math::js`; mismo orden de operaciones y mismas llamadas al azar. Los vectores no se cambian para que una prueba pase.
- **`Float32Array` es `f32`.** Las balas viven en arreglos de 32 bits: cada escritura redondea y cada lectura vuelve a `f64`.
- **`cocora-rules` no depende de Rapier** y compila para `wasm32-unknown-unknown`; `cocora-rayos`, solo nativo.
- **Datos horneados.** Ninguna cifra de `config.js` se copia a mano.
- **Entorno.** `export PATH="$HOME/.cargo/bin:$PATH"`, nunca dos `cargo` a la vez, y `rust/cocora-math/tests/data/rng.txt` no se agrega.

## Review Focus

- **Un campo ausente que JS trata distinto de 0.** `spec.burst`, `spec.altFire` o `spec.pellets` faltan en muchas armas. Prueba: Task 2, cada arma con sus claves presentes y ausentes.
- **Una bala que nace dentro de un cuerpo o de una pared,** o que perfora en el mismo punto donde termina el tramo. Prueba: Task 4.
- **Un rayo que da justo en el empate de dos cajas pegadas** (puertas y muros del barco). Rapier elige una; debe ser la misma. Prueba: Task 1, comparando el colisionador y no solo la distancia.
- **Un contenedor que cayó o una puerta abierta.** El mundo de Rust debe moverse y filtrar como `moveBox`, `refresh` y `enabledFilter`. Prueba: Task 1.
- **Configuración que manda un cliente viejo o malicioso** (texto donde va un número, `NaN`, claves de más). Prueba: Task 7.

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `rust/cocora-rayos/src/{lib,mundo}.rs` | `MundoRayos`: armar, `rayo`, `rayo_con_normal`, `mover_caja`, `refrescar`; `raycast_voxels` y `hay_vision` |
| `rust/cocora-rules/src/datos.rs` | Generado: armas, explosivos, botín y constantes |
| `rust/cocora-rules/src/{arma,disparo,balistica,bala,impacto,proteccion,granada,vuelo,colocados,grupos,caja,recarga,equipos,resurgimiento,revivir}.rs` | Un módulo por módulo de JS |
| `rust/cocora-rules/src/rayos.rs` | Trait `Rayos`, que implementa `cocora-rayos` |
| `tools/rust/hornearReglas.mjs` | Escribe `datos.rs`; con `--comprobar`, dice si está al día |
| `tools/rust/{vectoresReglas,huellaReglas}.mjs` | Casos y resultados de Node en `rust/cocora-rules/tests/data/` y `rust/cocora-rayos/tests/data/` |

### Task 1: Rayos contra el mapa

**Files:**
- Create: `rust/cocora-rayos/`, `rust/cocora-rules/src/{lib,rayos}.rs`
- Create: `tools/rust/vectoresReglas.mjs` (modo `rayos`)
- Test: `rust/cocora-rayos/tests/rayos_paridad.rs`

**Interfaces:**
- Consumes: `cocora_map::escenarios::Escenario`, `cocora_map::espacial::IndiceColisiones`
- Produces: `trait Rayos { fn rayo(&self, o: [f64; 3], d: [f64; 3], max: f64) -> Option<Golpe>; fn rayo_con_normal(...) -> Option<GolpeNormal>; }`, `struct Golpe { t: f64, colisionador: Option<usize> }`; `raycast_voxels(&dyn Rayos, medio_ancho, o, d, max) -> Rayo`; `hay_vision(&dyn Rayos, medio_ancho, a, b, tolerancia) -> bool`; `MundoRayos::armar(&Escenario)`, `mover_caja(usize)`, `refrescar()`

- [x] **Step 1:** Vectores: por mapa y semilla (0, 7, 12345, 202699, 4294967295), 4.000 rayos y 1.000 líneas de visión con `raycastVoxels`, `raycastNormal` y `hasLineOfSight`: distancia, índice del colisionador, punto y normal, en bits. Un tercio sale de alturas de ojos sobre el suelo; otro, pegado a paredes, puertas y vidrios; otro, hacia el borde del mapa.
- [x] **Step 2:** Segunda tanda sobre el mismo mapa con 10 puertas abiertas, 10 vidrios rotos y, en el Carguero, tres contenedores caídos (`moveBox` y `refresh`).
- [x] **Step 3:** Correr `cargo test -p cocora-rayos`: falla porque no existe `MundoRayos`.
- [x] **Step 4:** Implementar. Orden de creación: terreno (heightfield en `f32`, por columnas), cajas y cilindros en el orden de `allColliders`, saltando los de `meta.moving` y los de medida cero.
- [x] **Step 5:** `cargo test -p cocora-rayos` pasa. Mutación de control: invertir el orden de dos colisionadores y ver la prueba fallar.

### Task 2: Datos y reglas de disparo

**Files:** Create `tools/rust/hornearReglas.mjs`, `datos.rs`, `arma.rs`, `disparo.rs`, `balistica.rs` · Test: `rust/cocora-rules/tests/disparo_paridad.rs`

**Interfaces:**
- Produces: `struct Arma` con `Option` en cada clave que falte en alguna arma; `arma(id: &str) -> Option<&'static Arma>`; `cadencia_ok`, `anotar_disparo`, `direcciones_triangulo`, `tiros`, `dispersion`, `abertura_tras_disparo`, `desvio_perdigon`, `velocidad_lanzamiento`, `resolver_lob`, `mult_por_distancia`, `caida_bala`, `tiempo_vuelo`

- [x] **Step 1:** `hornearReglas.mjs` escribe `datos.rs`. Una clave de `WEAPONS` o `EXPLOSIVES` que la herramienta no conozca la detiene con el nombre de la clave.
- [x] **Step 2:** Vectores: cada arma × (mira, óptica, agachado, tendido, en el aire, deslizándose) × 4 velocidades × 3 aberturas; secuencias de 40 disparos con intervalos al azar para la cadencia; 500 direcciones para triángulo y perdigones, contando la vertical.
- [x] **Step 3:** Prueba en rojo, implementar, prueba en verde. Mutación: `CADENCE_SLACK` 0,82 → 0,83.

### Task 3: Zonas de impacto y protección

**Files:** Create `impacto.rs`, `proteccion.rs` · Test: `tests/impacto_paridad.rs`

**Interfaces:**
- Consumes: `cocora_sim::cobertura`
- Produces: `pose_de(&Cuerpo) -> Pose`, `rayo_da_en_cuerpo(o, d, &Cuerpo, max, inflar) -> Option<Impacto>`, `punto_del_cuerpo`, `mult_de_zona`, `absorber_con_chaleco`, `absorber_con_escudo`, `escudo_cubre`, `escudo_cubre_zona`

- [x] **Step 1:** Vectores: cada postura de `HITBOX_POSES` y cada cobertura × 16 giros × 60 rayos (al cuerpo, rasantes y desde dentro); escudo cada 5° alrededor, con cada fuente de daño; chaleco y escudo en 0, a medias y llenos.
- [x] **Step 2:** Rojo, implementar, verde. Mutación: radio de la cabeza + 1 mm.

### Task 4: Balas en vuelo

**Files:** Create `bala.rs` · Test: `tests/balas_paridad.rs`

**Interfaces:**
- Consumes: Tasks 1 y 2
- Produces: `struct Balas` (256, en `f32`), `lanzar`, `lanzar_de_arma`, `quitar`, `copiar`, `barrer(&mut self, i, dt, &mut impl Trazador) -> Fin`, `perforar`, `regla_perforacion`, `salida_de_caja`

- [x] **Step 1:** Vectores: 300 balas por mapa con el mundo de la Task 1, a pasos de 0,05 s, con todos los campos del pool en cada paso; perforación de vidrio, contraventana, puerta y reja; pool lleno; quitar en desorden; nacer dentro de una pared.
- [x] **Step 2:** Rojo, implementar, verde. Mutación: guardar una velocidad en `f64`.

### Task 5: Granadas, cohetes y explosivos colocados

**Files:** Create `granada.rs`, `vuelo.rs`, `colocados.rs` · Test: `tests/lanzables_paridad.rs`

**Interfaces:**
- Consumes: `Rayos` (Task 1), `resolver_lob` (Task 2)
- Produces: `paso_granada(&dyn Rayos, &mut Granada)`, `mecha_tras_cocinar`, `paso_vuelo`, `elevacion_lob`, `punto_de_plante`, `sensor_cruzado`, `factor_claymore`, `limite_plantados`, `empacar_colocado`

- [x] **Step 1:** Vectores: 200 lanzamientos por mapa seguidos hasta 6 s (rebotes en suelo, pared, esquina y barandas del barco) con el estado completo en cada paso; vuelo del RPG y del Javelin; 300 plantadas y cruces de sensor.
- [x] **Step 2:** Rojo, implementar, verde. Mutación: el margen 0,03 del rayo hacia abajo.

### Task 6: Inventario y recarga

**Files:** Create `grupos.rs`, `caja.rs`, `recarga.rs` · Test: `tests/inventario_paridad.rs`

**Interfaces:**
- Produces: `grupo_de`, `sincronizar_primarias`, `primaria_en`, `arma_del_grupo`, `contenido_de_caja`, `aplicar_de_caja`, `tomar_de_caja`, `planear_recarga`, `miras_compatibles`, `puede_silenciar`

- [x] **Step 1:** Vectores: 2.000 secuencias de 12 acciones al azar sobre un inventario (recoger, cambiar, tomar de caja, morir) con el estado completo tras cada una; todas las recargas por arma, cargador y faltante.
- [x] **Step 2:** Rojo, implementar, verde. Mutación: `CRATE_CARRY_LIMITS.medkit`.

### Task 7: Equipos, Resurgimiento y revivir

**Files:** Create `equipos.rs`, `resurgimiento.rs`, `revivir.rs` · Test: `tests/modos_paridad.rs`

**Interfaces:**
- Produces: `limpiar_config_equipos`, `limpiar_config_resurgimiento` (reciben `serde_json::Value`), `fases_tormenta`, `avanzar_tormenta`, `ganador_por_tiempo`, `repartir_equipos`, `son_aliados`, `ganador_resurgimiento`, `punto_de_reaparicion`, `paso_revivir`, `cuerpo_xz`

- [x] **Step 1:** Vectores: 500 configuraciones, la mitad inválidas (tipos cambiados, `null`, arreglos, claves de más); tormentas completas a 20 Hz; 1.000 reapariciones con 0 a 8 enemigos y aliados, con y sin visión, y con empates.
- [x] **Step 2:** Rojo, implementar, verde. Mutación: `>` por `>=` al elegir el punto.

### Task 8: Cerrar la 2b

- [x] CI: `cocora-rules` también para `wasm32`; `cocora-rayos` no. `hornearReglas.mjs --comprobar` y `vectoresReglas.mjs` antes de `cargo test`.
- [x] `docs/MIGRACION_RUST.md` (Fase 2b y estado), `CAMBIOS.md`, filas de `CLAUDE.md` para cada módulo portado y la skill `cocora-rust-paridad`.
- [x] Todas las comprobaciones: lint, tipos, pruebas de JS, `cargo fmt`, `clippy`, `cargo test`, WASM y todos los `--comprobar`.
- [x] Escribir el plan de la 2c y pedir su aprobación.
