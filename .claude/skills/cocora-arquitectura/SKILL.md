---
name: cocora-arquitectura
description: Arquitectura y patrones de diseño de CocoraStrike (servidor autoritativo, shared/ determinista, sala por mezclas, protocolo, predicción, mapas, datos horneados). Úsala al diseñar o agregar algo que cruza capas, como una acción nueva del jugador, un mensaje de red, un mapa u objeto del mapa, un sistema de la sala o un módulo del cliente, o al decidir dónde va un código.
---

# Arquitectura de CocoraStrike

Es un battle royale en el navegador. El servidor es Node con Express y Socket.IO; el cliente es Three.js sin empaquetador; `shared/` lo ejecutan los dos. Si la arquitectura de `CONTEXTO.md` contradice al código, manda el código.

## Principios que no se negocian

1. **El servidor manda.** Toda regla de juego, como el daño, el botín, la zona o el movimiento válido, se decide en `server/`. El cliente predice y dibuja. Si algo solo se cambia en el cliente, el servidor devuelve al jugador a su sitio.
2. **`shared/` es determinista.** Lo que corre en los dos lados da lo mismo bit a bit en cualquier motor y sistema:
   - el azar sale de `createRNG(seed)` de `shared/math.js`, nunca de `Math.random`;
   - la trigonometría y las potencias van con `shared/detMath.js`;
   - nada de `Date.now()` dentro de la simulación: el reloj viene de la sala;
   - lo que se mueve en el mapa (el puente, la rueda, el carrusel) sale del reloj de atracciones compartido.
3. **`shared/` no conoce ni el DOM ni Node.** No importa `three`, `fs`, `socket.io` ni nada de `client/` o `server/`. Las dependencias van de `client/` y `server/` hacia `shared/`, nunca al revés.
4. **Los datos pesados se hornean.** Modelos, colisiones y alturas se procesan una vez con `tools/*.mjs` y quedan como `*.data.js` o binarios. En la partida no se parsean GLB para calcular colisiones.

## Dónde va cada cosa

| Capa | Carpeta | Contenido |
|---|---|---|
| Compartido | `shared/` | `config.js` (constantes), `protocol.js` (mensajes), `physics/` (movimiento, colisión, cobertura, saltos), `map/` (generadores y consultas de suelo), `maps.js` (catálogo de mapas). Entrada: `shared/mapData.js` |
| Servidor | `server/` | `index.js` (Express y Socket.IO), `connections.js` (eventos), `validation.js` (limpieza y límites), `gameRoom.js` (la partida), `room/*.js` (un tema por archivo), `nav/` (malla de los bots), `recording/` (grabación) |
| Cliente | `client/js/` | `main.js` une todo; `net/` red, predicción e interpolación; `player/` personaje, animación y cámara; `world/` lo que se dibuja; `ui/` pantallas y HUD; `core/` bucle, calidad, entrada y utilidades; `audio/` |
| Herramientas | `tools/` | Horneado de datos, importadores y medición |
| Servidor que se juega | `rust/` | Puerto de `server/` y de la simulación de `shared/`; es lo que corre `npm start` (skill `cocora-rust-paridad`). `server/` es su referencia hasta la etapa 5c |

## Patrones de diseño en uso

Sigue estos patrones; no inventes otros para el mismo problema.

- **Sala por mezclas.** `GameRoom` (`server/gameRoom.js`) tiene el estado. Cada tema vive en `server/room/<tema>.js`, que exporta un objeto `<tema>Methods` con métodos que usan `this` como la sala. Esos objetos se mezclan con `Object.assign(GameRoom.prototype, …)`. Para un sistema nuevo, crea `server/room/<tema>.js` con `export const <tema>Methods = { … }` y agrégalo a la lista de `gameRoom.js`. En el cliente, las clases grandes se parten igual, con `mixMethods` de `client/js/core/mixin.js`, que avisa si un nombre se repite.
- **Tick fijo y entrega por instantáneas.** El servidor simula a 20 Hz (`TICK_RATE` en `server/room/constants.js`) y difunde instantáneas codificadas (`shared/snapshotCodec.js`, `shared/snapshotBinary.js`). El cliente dibuja a 60+ FPS e interpola a los demás unos 100 ms en el pasado (`client/js/net/interpolation.js`).
- **Predicción y reconciliación.** El jugador local corre el mismo `shared/physics/playerController.js` que el servidor y se corrige con `shared/physics/reconcile.js`. Un campo nuevo del estado de movimiento va en `PREDICTION_CARRY_FIELDS`, o la predicción lo pierde. Con `?simwasm`, el cliente predice y re-simula con el paso de Rust compilado a WASM (`client/js/net/wasmSim.js`, misma firma que `stepPlayer`; `?simwasm=sombra` solo compara), así que ese campo va también en `rust/cocora-sim/src/puente.rs`.
- **Dos caminos de red.** Con el servidor de Rust y `COCORA_CANAL=1`, el `world_tick` y los pasos del jugador van por un canal UDP (WebRTC, `client/js/net/worldChannel.js`) y todo lo demás por Socket.IO. Un paquete lleva cuanto falta por confirmar, así que nada se reenvía. Entre los dos caminos no hay orden: un evento puede llegar después de un tick más nuevo. Lo que deba llegar siempre va por Socket.IO.
- **Compensación de latencia.** Los disparos se resuelven contra las posiciones rebobinadas (`server/room/lagCompensation.js`).
- **Validación en el borde.** Todo mensaje entrante pasa por `RATE_LIMITS` y `sanitizers[evento]` de `server/validation.js` antes de llegar a la sala. Lo que un abatido no puede hacer va en `BLOCKED_WHILE_DOWNED` (`server/connections.js`).
- **Registro y catálogo.** Los mapas solo se agregan en `shared/maps.js` y los genera `generateMap(seed, mapId)` de `shared/map/mapRegistry.js`. Las armas y los vehículos tienen su registro en `shared/` (`weapons.js`, `vehicles.js`). Para agregar uno, se agrega al registro; no se crean ramas `if` por id.
- **Generadores por pasos.** El trabajo largo (generar el mapa, cargar mundo) es `function*` con `yield` entre etapas, para repartirlo entre cuadros o ticks sin congelar.
- **Índices espaciales.** Las colisiones y las consultas de cercanía van por `shared/spatial.js` (rejilla gruesa y fina), no por recorridos de listas completas.
- **Dibujo por instancias con recorte.** Lo repetido es `InstancedMesh` y `maleconCulling.js` / `instanceCulling.js` deciden qué se ve. El detalle baja por distancia (`*Lod.js`).

## Recetas

**Acción nueva del jugador**
1. Agrega el mensaje en `C2S` de `shared/protocol.js`.
2. Agrega su limpiador en `sanitizers` y su límite en `RATE_LIMITS` (`server/validation.js`).
3. Conéctalo en `server/connections.js`. Decide si va en `BLOCKED_WHILE_DOWNED`.
4. Pon la lógica en el `server/room/<tema>.js` que corresponda.
5. Si hay respuesta, agrégala en `S2C` y recíbela en `client/js/net/network.js`.
6. Prueba: `gameRoom` más la del tema.

**Dato nuevo por jugador en la instantánea:** `snapshotCodec.js`, `snapshotBinary.js` y `network.js`, con la prueba `snapshotCodec`.

**Objeto nuevo en un mapa:** su colisión va en `shared/map/…` y su dibujo en `client/js/world/…`. Cambia los dos, o el jugador choca con algo invisible o atraviesa algo visible. Si el mapa tiene bots, revisa también la malla de navegación.

**Mapa nuevo:** agrégalo en `shared/maps.js` y en `mapRegistry.js`. Usa `map.waterLevel`, `map.worldHalf`, `map.playBounds` y `map.stormPhases`, nunca las medidas del Cocora. Revisa `lobby.js`, `mapLoad.js` y `buildMatchMap` de `main.js`, con las pruebas `mapRegistry`, `mapIdFlow` y `cargaMapa`.

## Antes de dar por bueno un diseño

- ¿Está la regla en el servidor y el cliente solo la predice o la dibuja?
- ¿Corre igual en Node y en el navegador lo que agregaste a `shared/`?
- ¿Revisaste la fila de `CLAUDE.md` del archivo que tocaste?
- ¿Reusaste el patrón existente en vez de crear uno paralelo?
