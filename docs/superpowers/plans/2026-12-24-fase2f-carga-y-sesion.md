# Fase 2f de la migración a Rust: carga y sesión en la LAN

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar listo el servidor de Rust para jugar Resurgimiento con personas en la red local, y con esa sesión cerrar las fases 1 y 2.

**Architecture:** Primero se completa lo que la sesión necesita: el registro en `logs/` y el acceso desde otros equipos. Después se le exige al servidor más de lo que pedirá la sesión: sala llena, red mala y una hora seguida, con los jugadores automáticos que ya existen. Al final, una sola sesión con personas usa los dos servidores: Battle Royale en Node y Resurgimiento en Rust.

**Tech Stack:** Rust 1.100, `axum` 0.8, `socketioxide` 0.19, `chrono` (hora local) e `if-addrs` (adaptadores de red), Node y `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): «Cierre de la fase 1» (tabla de decisión), «Fase 2e» y «Paridad y pruebas» (puntos 5 y 6). Guía de la sesión: [docs/PRUEBA_LAN_RUST.md](../../PRUEBA_LAN_RUST.md).

## Antes de aprobar

1. **La sesión la hacen ustedes.** Yo dejo el servidor probado, la guía y los comandos; las partidas piden de 5 a 7 personas en la misma red. La fase 2 no se cierra sin eso.
2. **Una sola sesión para las dos fases.** La de la fase 1 sigue pendiente. Se juegan 5 partidas: dos de Battle Royale en Node (Valle y Malecón) y tres de Resurgimiento en Rust (dos en el Pueblo y una en el Carguero).
3. **`logs/` pasa a Rust ahora, no en la fase 3.** Los informes `MEDIDA` de cada jugador salen de ahí, y hoy el servidor de Rust solo los muestra en la consola, cortados.
4. **La red mala se imita con un intermediario propio en Node**, que atrasa y detiene el tráfico. No imita la pérdida de paquetes: sobre TCP se nota como pausas, y eso es lo que se prueba. `clumsy` haría pérdida de verdad, pero hay que instalarlo con permisos de administrador.
5. **Dos librerías nuevas en Rust: `chrono` e `if-addrs`.** La biblioteca estándar no da la hora local, que usan los informes, ni la lista de adaptadores de red.
6. **Node sigue siendo el servidor de `npm start`.** El de Rust se abre a la red solo durante la sesión, con `HOST`.

## Global Constraints

- **Se trabaja en `dev-dairo`, en esta carpeta.** Sin worktrees, sin `push` y **sin commit** hasta que el usuario lo pida.
- **No se toca `client/`, `server/` ni `shared/`.** Si aparece un error en JS, se anota y se porta igual.
- **`logs/` y `recordings/` tienen nombres de personas:** no van a git, al CI ni a ningún servicio.
- **El servidor de Rust y el de Node pueden escribir en el mismo archivo de `logs/`** el mismo día: cada aviso se agrega con una sola escritura.
- **Primero la prueba en rojo;** al final de cada tarea, una mutación de control.
- **Las medidas se hacen con el equipo quieto** y un servidor a la vez.
- **Entorno.** `export PATH="$HOME/.cargo/bin:$PATH"`, nunca dos `cargo` a la vez sobre el mismo `target`, y `rust/cocora-math/tests/data/rng.txt` no se agrega.

## Review Focus

- **Un aviso de error con saltos de línea o secuencias de terminal:** no puede fingir otra línea `MEDIDA`. Prueba: Task 1.
- **Alguien con la red detenida 10 s en una sala llena:** los demás siguen a 20 ticks por segundo y él vuelve con un fotograma clave. Prueba: Task 2.
- **Partidas seguidas durante una hora:** la memoria no crece y no quedan jugadores ni mallas de partidas viejas. Prueba: Task 3.
- **Cerrar el servidor con la partida andando:** la grabación queda completa. Prueba: Task 3.
- **Otro equipo de la red con dos adaptadores en el servidor:** la dirección que se muestra es la que sirve. Prueba: Task 1.

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `rust/cocora-server/src/registro.rs` (nuevo) | `server/clientErrors.js`: limpiar el aviso y escribirlo en `logs/errores-AAAA-MM-DD.log` |
| `rust/cocora-server/src/web.rs` | Usa `registro.rs` en vez de la línea de consola recortada |
| `rust/cocora-server/src/red_local.rs` (nuevo) | Las direcciones de cada adaptador, con las reales primero (`server/lanAddresses.js`) |
| `test/rustServidorRegistro.test.js` (nuevo) | El registro de Rust leído por `readReports.mjs` |
| `tools/rust/redMala.mjs` (nuevo) | Intermediario TCP con retardo, variación y pausas |
| `tools/rust/cargaServidor.mjs` (nuevo) | Partidas seguidas durante una hora |
| `tools/rust/medirServidor.mjs` | Sala llena y red mala, contra cada servidor |
| `docs/PRUEBA_LAN_RUST.md` | La guía de la sesión con los dos servidores |

---

### Task 1: Lo que la sesión necesita

**Files:** `rust/cocora-server/src/{registro,red_local,web,main}.rs`; `test/rustServidorRegistro.test.js`.

**Interfaces:** produce `registro::Registro::escribir(&self, texto: &str)` y `red_local::direcciones() -> Vec<IpAddr>`.

- [x] En rojo: los casos de `test/clientErrors.test.js` contra el binario. El mismo aviso mandado a Node y a Rust deja el mismo texto en el archivo, salvo la hora.
- [x] `registro.rs`: `sanitizeClientError`, tope de 5 MB por archivo, borrado de los de más de 14 días y hora local. La carpeta se elige con `ERROR_LOG_DIR`, como en Node; por defecto, `logs/`.
- [x] Sin permiso de escritura, avisa una vez en la consola y el servidor sigue.
- [x] Un `panic` de la sala también queda en el registro, como `SERVIDOR`.
- [x] `npm run informes` lee un archivo escrito por Rust y da la misma tabla que con el de Node.
- [x] Direcciones de todos los adaptadores, y comprobar el sondeo desde otra página (CORS), que en Node está abierto. Se decidió dejarlo cerrado.
- [x] Mutación: no limpiar los saltos de línea; escribir sin tope.

### Task 2: Sala llena y red mala

**Files:** `tools/rust/medirServidor.mjs`; `tools/rust/redMala.mjs`.

- [x] Medir cuántas personas admite cada escenario y llenar la sala: 24 conexiones, con los bandos completos y las demás mirando o esperando, según lo que permita el modo.
- [x] Ocho personas automáticas (4 contra 4, sin bots) y cuatro con cuatro bots en difícil, en los dos mapas, contra Node y contra Rust: tick p50, p95 y máximo, retraso, memoria y KB/s por cliente.
- [x] Red mala en la mitad de los clientes: 80 ms ± 40 ms, pausas de 300 ms cada 5 s y una de 10 s. **Pasa si** los demás reciben al menos el 98 % de sus ticks y nadie sano se desconecta.
- [x] La grabación de esas partidas se repite en Node sin diferencias.
- [x] Mutación: quitar `Compuerta` hace fallar la prueba de la pausa de 10 s (la de `rustSocket`; `medirServidor.mjs` solo la muestra).

### Task 3: Una hora seguida

**Files:** `tools/rust/cargaServidor.mjs`.

- [x] Partidas de 5 minutos una tras otra durante una hora, alternando mapa, con gente que entra, sale, se cae y vuelve. Corre aparte y no hay que mirarla.
- [x] **Pasa si** la memoria después de la última partida no supera en más de 20 MB la de después de la segunda, ningún tick pasa de 50 ms y ninguna orden queda sin atender.
- [x] Cerrar con `Ctrl+C` a mitad de una partida: la grabación termina bien y Node la repite.
- [x] La grabación de la hora se repite en Node sin diferencias.

### Task 4: La guía de la sesión

**Files:** `docs/PRUEBA_LAN_RUST.md`; `docs/MIGRACION_RUST.md`.

- [x] Paso nuevo: compilar `cocora-server`, abrirlo con `HOST` y permitirlo en el Firewall de Windows. Los comandos de PowerShell se prueban aquí uno por uno.
- [x] Partidas 1 y 2 en Node y 3, 4 y 5 en Rust, con los mismos enlaces `?simwasm&protowasm` y `sombra`. Comprobar antes que el cliente con WASM funciona contra Rust.
- [x] Cómo revisar las grabaciones de cada servidor: `repetir:rust` para las cinco, y `npm run repetir` para las tres de Rust.
- [x] Tabla de salida de la fase 2 en `MIGRACION_RUST.md`: grabaciones de Rust sin diferencias en Node, ping p50 y p99, correcciones por minuto frente a Node, cortes y cierres de golpe, y tick más largo.
- [x] Ensayo completo de la guía en este equipo con dos navegadores y jugadores automáticos.

### Task 5: Cierre del código

- [x] CI: `rustServidorRegistro`; rutas de `server/clientErrors.js`.
- [x] `docs/MIGRACION_RUST.md`, `CAMBIOS.md`, filas de `CLAUDE.md` y las skills.
- [x] Todas las comprobaciones: lint, tipos, pruebas de JS, `cargo fmt`, `clippy`, `cargo test`, WASM y todos los `--comprobar`.

### Task 6: La sesión (con ustedes)

- [ ] Jugar las 5 partidas con la guía.
- [ ] Revisar las grabaciones y los informes, y llenar las dos tablas sin nombres.
- [ ] Decidir si la fase 2 se cierra y si se escribe el plan de la fase 3 (Battle Royale en Rust).
