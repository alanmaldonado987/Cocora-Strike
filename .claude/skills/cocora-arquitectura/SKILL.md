---
name: cocora-arquitectura
description: Arquitectura y patrones de diseño de CocoraStrike (servidor autoritativo, shared/ determinista, sala en Rust por temas, protocolo, predicción, mapas, datos horneados). Úsala al diseñar o agregar algo que cruza capas, como una acción nueva del jugador, un mensaje de red, un mapa u objeto del mapa, un sistema de la sala o un módulo del cliente, o al decidir dónde va un código.
---

# Arquitectura de CocoraStrike

Es un battle royale en el navegador. El servidor es Rust (`rust/`, con `axum` y `socketioxide`); el cliente es Three.js sin empaquetador; `shared/` lo ejecuta el cliente y su puerto en Rust, el servidor. Si la arquitectura de `CONTEXTO.md` contradice al código, manda el código.

## Principios que no se negocian

1. **El servidor manda.** Toda regla de juego, como el daño, el botín, la zona o el movimiento válido, se decide en `rust/cocora-sala`. El cliente predice y dibuja. Si algo solo se cambia en el cliente, el servidor devuelve al jugador a su sitio.
2. **`shared/` es determinista.** Da lo mismo bit a bit en cualquier motor y sistema, y también en su puerto de Rust (skill `cocora-rust-paridad`):
   - el azar sale de `createRNG(seed)` de `shared/math.js`, nunca de `Math.random`;
   - la trigonometría y las potencias van con `shared/detMath.js`;
   - nada de `Date.now()` dentro de la simulación: el reloj viene de la sala;
   - lo que se mueve en el mapa (el puente, la rueda, el carrusel) sale del reloj de atracciones compartido.
3. **`shared/` no conoce ni el DOM ni Node.** No importa `three`, `fs`, `socket.io` ni nada de `client/`. Las dependencias van de `client/` hacia `shared/`, nunca al revés.
4. **Los datos pesados se hornean.** Modelos, colisiones y alturas se procesan una vez con `tools/*.mjs` y quedan como `*.data.js` o binarios. En la partida no se parsean GLB para calcular colisiones.

## Dónde va cada cosa

| Capa | Carpeta | Contenido |
|---|---|---|
| Compartido (cliente, herramientas y pruebas) | `shared/` | `config.js` (constantes), `protocol.js` (mensajes), `physics/` (movimiento, colisión, cobertura, saltos), `map/` (generadores y consultas de suelo), `maps.js` (catálogo de mapas). Entrada: `shared/mapData.js` |
| Servidor | `rust/` | `cocora-server`: red (`red.rs`, `conexiones.rs`), limpieza y límites (`limpieza.rs`), archivos, panel y registro. `cocora-sala`: la partida (`sala.rs`, y un tema por archivo). `cocora-bots`: malla de los bots. `cocora-map`, `cocora-sim`, `cocora-rules`, `cocora-rayos` y `cocora-proto`: los puertos de `shared/` |
| Cliente | `client/js/` | `main.js` une todo; `net/` red, predicción e interpolación; `player/` personaje, animación y cámara; `world/` lo que se dibuja; `ui/` pantallas y HUD; `core/` bucle, calidad, entrada y utilidades; `audio/` |
| Herramientas | `tools/` | Horneado de datos, importadores y medición |

## Patrones de diseño en uso

Sigue estos patrones; no inventes otros para el mismo problema.

- **Sala por temas.** `Sala` (`rust/cocora-sala/src/sala.rs`) tiene el estado y no sabe de conexiones: recibe entradas y devuelve avisos. Cada tema es un módulo con su `impl Sala`. Para un sistema nuevo, crea `<tema>.rs`, agrégalo a `lib.rs` y llama su paso en el tick. En el cliente, las clases grandes se parten igual, con `mixMethods` de `client/js/core/mixin.js`, que avisa si un nombre se repite.
- **Tick fijo y entrega por instantáneas.** El servidor simula a 20 Hz (`ritmo.rs` de `cocora-server`) y difunde instantáneas codificadas (`shared/snapshotCodec.js`, `shared/snapshotBinary.js`). El cliente dibuja a 60+ FPS e interpola a los demás unos 100 ms en el pasado (`client/js/net/interpolation.js`).
- **Predicción y reconciliación.** El jugador local corre `shared/physics/playerController.js`, cuyo puerto corre el servidor (`rust/cocora-sim`), y se corrige con `shared/physics/reconcile.js`. Un campo nuevo del estado de movimiento va en `PREDICTION_CARRY_FIELDS`, o la predicción lo pierde. Con `?simwasm`, el cliente predice y re-simula con el paso de Rust compilado a WASM (`client/js/net/wasmSim.js`, misma firma que `stepPlayer`; `?simwasm=sombra` solo compara), así que ese campo va también en `rust/cocora-sim/src/puente.rs`.
- **Dos caminos de red.** Con `COCORA_CANAL=1`, el `world_tick` y los pasos del jugador van por un canal UDP (WebRTC, `client/js/net/worldChannel.js`) y todo lo demás por Socket.IO. Un paquete lleva cuanto falta por confirmar, así que nada se reenvía. Entre los dos caminos no hay orden: un evento puede llegar después de un tick más nuevo. Lo que deba llegar siempre va por Socket.IO.
- **Compensación de latencia.** Los disparos se resuelven contra las posiciones rebobinadas (`rust/cocora-sala/src/rebobinado.rs`).
- **Validación en el borde.** Todo mensaje entrante pasa por su límite y su limpiador de `rust/cocora-server/src/limpieza.rs` antes de llegar a la sala. Lo que un abatido no puede hacer se declara ahí con `de_pie`.
- **Registro y catálogo.** Los mapas solo se agregan en `shared/maps.js` y los genera `generateMap(seed, mapId)` de `shared/map/mapRegistry.js`. Las armas y los vehículos tienen su registro en `shared/` (`weapons.js`, `vehicles.js`). Para agregar uno, se agrega al registro; no se crean ramas `if` por id.
- **Generadores por pasos.** El trabajo largo (generar el mapa, cargar mundo) es `function*` con `yield` entre etapas, para repartirlo entre cuadros o ticks sin congelar.
- **Índices espaciales.** Las colisiones y las consultas de cercanía van por `shared/spatial.js` (rejilla gruesa y fina), no por recorridos de listas completas.
- **Dibujo por instancias con recorte.** Lo repetido es `InstancedMesh` y `maleconCulling.js` / `instanceCulling.js` deciden qué se ve. El detalle baja por distancia (`*Lod.js`).

## Recetas

**Acción nueva del jugador**
1. Agrega el mensaje en `C2S` de `shared/protocol.js`.
2. Declara el mensaje con su límite y su limpiador en `rust/cocora-server/src/limpieza.rs`. Decide si va con `de_pie`.
3. Atiéndelo en `entrada` (`rust/cocora-sala/src/sala.rs`).
4. Pon la lógica en el módulo de `cocora-sala` que corresponda. Si el cliente la predice, va también en `shared/`, con la misma cuenta.
5. Si hay respuesta, agrégala en `S2C` y recíbela en `client/js/net/network.js`.
6. Prueba la regla en `rust/cocora-sala/src/pruebas/` y el mensaje en `limpieza.rs`.

**Dato nuevo por jugador en la instantánea:** `snapshotCodec.js`, `snapshotBinary.js` y `network.js`, y en Rust `cocora-proto` y `codificador.rs`, con las pruebas `snapshotCodec` y `wasmProto`.

**Objeto nuevo en un mapa:** su colisión va en `shared/map/…` y su dibujo en `client/js/world/…`. Cambia los dos, y el puerto de `rust/cocora-map`, o el jugador choca con algo invisible o atraviesa algo visible. Si el mapa tiene bots, revisa también la malla de navegación.

**Mapa nuevo:** agrégalo en `shared/maps.js` y en `mapRegistry.js`, y pórtalo a `rust/cocora-map`. Usa `map.waterLevel`, `map.worldHalf`, `map.playBounds` y `map.stormPhases`, nunca las medidas del Cocora. Revisa `vestibulo.rs` de `cocora-sala`, `mallas.rs` de `cocora-server` y `buildMatchMap` de `main.js`, con las pruebas `mapRegistry` y `rustServidor`.

## Antes de dar por bueno un diseño

- ¿Está la regla en el servidor y el cliente solo la predice o la dibuja?
- ¿Lo que agregaste a `shared/` da lo mismo en el navegador y en su puerto de Rust?
- ¿Revisaste la fila de `CLAUDE.md` del archivo que tocaste?
- ¿Reusaste el patrón existente en vez de crear uno paralelo?
