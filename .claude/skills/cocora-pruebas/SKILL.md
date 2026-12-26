---
name: cocora-pruebas
description: Cómo probar y verificar cambios en CocoraStrike: pruebas con node:test, qué prueba corre cada área, pruebas e2e con Playwright y verificación en el navegador. Úsala al escribir o arreglar una prueba, antes de decir que algo funciona y al verificar un cambio visual o de jugabilidad.
---

# Pruebas en CocoraStrike

Nada está listo si no lo prueba un comando cuya salida leíste. «Debería funcionar» no cuenta.

## Pruebas unitarias e integración (`test/`)

- Un archivo por tema: `test/<tema>.test.js`, con `import { test } from 'node:test'` y `import assert from 'node:assert/strict'`. No se usa Jest, Mocha ni Chai.
- El nombre de la prueba es una frase en español que dice el comportamiento, con el sujeto adelante: `test('carguero: Equipos empieza en las bases del mapa aunque se pida avión', …)`. Si se repite por mapa o por caso, se genera en un bucle con el id en el nombre.
- Arriba del archivo va un comentario que dice qué módulos cubre.
- Se prueba código real. La sala se prueba en Rust (abajo); para mapas, `generateMap(seed, id)` con una semilla fija. Mocks solo de lo que sale del proceso (red, disco).
- Si la prueba usa Rapier, inicia el motor en un `before` con `initPhysicsEngine(...)`, como en `test/contenedores.test.js`.

| Para | Comando |
|---|---|
| Una prueba | `node --test test/<tema>.test.js` |
| Una prueba por nombre | `node --test --test-name-pattern="<parte del nombre>" test/<tema>.test.js` |
| Todas | `npm test` |
| Lint, tipos y todas | `npm run check` (tarda varios minutos: córrelo en segundo plano) |
| End to end | `npm run test:e2e` (Playwright, `test/e2e/*.spec.js`) |
| Revisar los informes `MEDIDA` de la LAN | `npm run informes -- <log> --personas N` (prueba: `readReports`) |
| Repetir una grabación | `npm run repetir -- <archivo .cocorarec.gz>` |
| Reglas de la partida | `cargo test --release --locked -p cocora-sala --manifest-path rust/Cargo.toml` (partidas congeladas y `src/pruebas/`) |

Qué prueba va con qué archivo: la columna «Prueba» de la tabla de `CLAUDE.md`.

## Cómo escribirlas

1. Primero la prueba, y mírala fallar por la razón correcta. Si pasa antes del cambio, no prueba nada.
2. Antes de escribirla, piensa qué cambio del código la haría fallar. Si no se te ocurre ninguno, la prueba no sirve.
3. Para un error reportado, la prueba lo reproduce primero, y luego viene el arreglo.
4. Compara valores exactos. En `shared/` el resultado es determinista: una tolerancia esconde diferencias reales, salvo que la regla sea aproximada.
5. Corre la prueba del área **y** las de la tabla de `CLAUDE.md` del archivo que tocaste.

**Pruebas con el binario de Rust.** `rustSocket`, `rustServidor*` y `serverProcess` se saltan si no están compilados `cocora-sala` y `cocora-server` (`cargo build --release -p <crate> --manifest-path rust/Cargo.toml`), y con un binario viejo no se prueba el código actual. La que abre el servidor a la red pregunta por el firewall de Windows: ahí solo corre con `COCORA_PROBAR_RED=1`. La e2e juega Battle Royale y, con `E2E_MODO=resurgimiento`, Resurgimiento.

**Reglas de la partida.** Se prueban en `rust/cocora-sala/src/pruebas/`, con una `Sala` y las ayudas de su `mod.rs`. Además, 80 partidas congeladas (`rust/cocora-sala/tests/data/partidas/`) dicen si algo cambió sin querer. Lo que respondía el servidor de Node, que ya no está, quedó en `test/fixtures/respuestasNode.json`, y sus `world_tick`, en `test/helpers/ticksCongelados.mjs`. Qué reemplazó a cada prueba vieja: `docs/EQUIVALENCIA_PRUEBAS.md`.

**Pruebas con WASM.** `wasmSim` y `wasmProto` se saltan (entera o en parte) sin `shared/wasm/`: corre `npm run wasm` y mira que no salgan como `skipped`. Con un WASM viejo no se prueba el código actual.

**Pruebas inestables.** `viewmodelBuildQueue` y `viewmodelVisible` a veces fallan con el equipo cargado. Córrelas solas antes de darlas por rotas. Si otra prueba falla y no es por tu cambio, dilo con su nombre: no la ignores.

## Verificar en el navegador

Si el cambio se ve o se siente en el juego (dibujo, cámara, animación, HUD, movimiento), las pruebas no bastan.

1. Arranca el servidor con la configuración `cocora` de `.claude/launch.json` (es local y no va a git; si no existe, créala con `npm start` en el puerto 3000 y `HOST=127.0.0.1`, para que Windows no pregunte por la red). En la app de escritorio se usa `preview_start`. No lo lances con Bash.
2. Herramientas para revisar:
   - `?debug` en la URL expone `window.__cocoro`;
   - `?sinrecorte` apaga el recorte del Malecón para comparar FPS;
   - en Práctica, `º` o `F2` abre la consola (`ir levadizo`, `carro tesla`).
3. Reproduce el encuadre del reporte: misma posición, cámara en tercera persona (`V`) y cerca de los objetos afectados. Un arreglo visto de lejos o en silueta no está verificado.
4. Revisa la consola del navegador y `logs/errores-AAAA-MM-DD.log`.
5. **Con la pestaña oculta el juego baja a 1–6 FPS** y el servidor corrige al jugador. No midas movimiento ni rendimiento así.
6. Muestra la prueba: una captura del cambio y, si es de rendimiento, las cifras antes y después.
7. Al terminar, cierra el navegador y el servidor que abriste.

## Antes de decir «listo»

- Pruebas del área y de las filas de `CLAUDE.md`: en verde, con la salida leída.
- `npm run lint` limpio; si tocaste `shared/`, también `npm run typecheck`.
- Si se ve en el juego, verificado en el navegador desde el encuadre del reporte.
- Si algo quedó sin verificar, dilo así.
