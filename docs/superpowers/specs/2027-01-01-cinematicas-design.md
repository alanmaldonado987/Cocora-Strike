# Sistema de cinemáticas estilo Warzone (carga sin bloqueo, intro de avión y extracción final)

**Fecha:** 2027-01-01 · **Estado:** borrador para revisión

## Por qué

Hoy el juego pasa de imágenes estáticas (`splash*.jpg` en el arranque y fotos `.webp` en `mapLoading.js`) directo a la cabina del avión o al resumen HTML de `gameoverScreen`. Agregar cinemáticas al arrancar el juego, al entrar en partida y al coronar a los ganadores eleva la presentación al nivel de un battle royale moderno (estilo COD Warzone) **sin sacrificar tiempos de carga ni los 60 FPS en portátiles y móviles**.

## Objetivos

1. **Cinemática de arranque del juego:** video fluido en `#loading-screen` mientras `main.js` ejecuta `preloadJobs`, crea el renderer y compila shaders en segundo plano.
2. **Cinemática de inicio de partida (avión):**
   - *Durante la carga del mapa:* video en `mapLoading.js` sin retrasar `world.buildFromSeedAsync` ni `gpuWarmUp`.
   - *Al entrar al avión:* secuencia 3D en tiempo real de `4.2 s` sobre la aeronave real (`AC-130J` o `CH-47F`) y los personajes reales sentados en cabina antes de ceder el control de salto.
3. **Cinemática de fin de partida (extracción de ganadores):** secuencia 3D en tiempo real de `10.5 s` en `onGameOver` donde un **CH-47F Chinook** desciende a un punto despejado del mapa actual, recoge al ganador o escuadra ganadora con sus skins y armas reales, y despega mientras entra el resumen de victoria.
4. **Cero bloqueo de carga:** ninguna cinemática frena `preloadJobs`, `buildMatchMap`, `gpuWarmUp` ni el envío de `net.mapReady()`.
5. **Cero impacto en la simulación determinista:** toda la v1 vive en el cliente (y un soporte HTTP estándar `Range` en `cocora-server`), sin tocar `shared/` ni romper las 85 partidas congeladas de `cocora-sala`.

## No objetivos (v1)

- Bloquear físicamente en el servidor el salto del avión durante los 4.2 s de la intro (en v1 la intro se corta al instante si el jugador decide saltar con `Espacio`).
- Diálogos con doblaje de voz por personaje o lip-sync.
- Modificar `GAME_OVER_AUTO_LOBBY_MS` (`30 s` en `rust/cocora-sala/src/sala.rs`): los `10.5 s` de extracción caben con margen de sobra.
- Cinemáticas personalizadas distintas para cada uno de los 21 personajes (todos usan su propio avatar y animaciones/emotes ya existentes).

## Anti-objetivos (sería un fracaso aunque funcione)

- Aumentar el tiempo hasta `cargaLista` o hasta `net.mapReady()` en más de 50 ms por culpa de una cinemática.
- Provocar tirones de compilación de shaders (`gpuWarmUp`) al disparar la extracción final (no se crean materiales ni geometrías pesadas nuevas al terminar la partida).
- Que el helicóptero de extracción atraviese edificios, puentes, árboles o el techo del barco.
- Que una cinemática atrape al jugador o deje cámara, HUD o `world.planeMesh` rotos al saltar, abandonar la partida o volver al lobby.
- Requerir descargas pesadas que saturen una partida LAN de 24 jugadores (límite estricto por clip: ≤ 4 MB).

---

## Restricciones encontradas en el código

1. **Hilo principal compartido (JS + WebGL):** en el navegador, `world.buildFromSeedAsync` (`yieldForPaint` / `slicedWork.js`) y `gpuWarmUp` corren en el hilo principal. Un `<video>` HTML5 se decodifica por hardware fuera del hilo de JS y no compite por WebGL; una escena 3D simultánea durante la carga sí competiría y alargaría la espera.
2. **Servidor estático en Rust ([archivos.rs](../../../rust/cocora-server/src/archivos.rs)):**
   - `tipo()` hoy no registra `mp4` ni `webm` (se servirían como `application/octet-stream`).
   - `mandar_archivo()` responde `Accept-Ranges: none` sin soporte de `206 Partial Content`. Safari/iOS exige `Range` requests para reproducir `<video>`, y Chrome las usa para reproducir en streaming sin descargar el archivo completo antes.
3. **Aeronaves ya cargadas y precalentadas:** `world.initAircraft()` ([world.js](../../../client/js/world/world.js)) arma al arranque tanto el `AC-130J Ghostrider` como el `CH-47F Chinook` dentro de `world.planeMesh`, con API articulada (`setThrottle`, `setDoorsOpen`, `aimTurrets`, `setFiring`, `update`) y materiales ya calentados por `gpuWarmUp`.
4. **Patrón de cámara superpuesta ya probado:** [killcam.js](../../../client/js/player/killcam.js) ya demuestra cómo tomar control limpio de `camera`, ocultar avatares reales/HUD (`body.killcam-on`), actualizar el visor de recorte (`pickRenderViewer` en `main.js`) y limpiar al salir.
5. **Espera sincronizada de mapa:** el servidor ([vestibulo.rs](../../../rust/cocora-sala/src/vestibulo.rs), [sala.rs](../../../rust/cocora-sala/src/sala.rs)) mantiene el avión congelado mientras `esperando_mapa()` es verdadero (hasta `MAP_LOAD_WAIT_MS = 60 s`). El cliente solo manda `net.mapReady()` dentro de `matchDrawable()`.
6. **Modos sin avión:** escenarios pequeños (`pueblo_atomico`, `carguero`, `castillo_san_felipe`), Equipos, Resurgimiento, Captura la bandera, Carrera de armas y Modo Zombie inician en tierra (`placeOnGround`), sin `planeState`.
7. **Datos del ganador en `game_over`:** el payload `game_over` trae `winnerId`, `teams.winner` y `ranking` (`id`, `name`, `kills`, `team`, `placement`), pero no `character` ni `weaponSkins`. Sin embargo, el cliente ya recibió el `character`, `weapon` y `weaponSkins` de todos los participantes en `GAME_STARTED` (`data.players`) y en `net.remotePlayers` / `localPlayer`.
8. **Autoplay en navegadores:** antes del primer clic del usuario, `<video>` solo puede autoreproducirse si tiene `muted`. En Electron (`desktop/client/main.js`) puede permitirse con audio si se desea.

---

## Arquitectura general: dos capas complementarias

```mermaid
flowchart LR
    subgraph CapaA["Capa A · Video HTML5 (mientras carga en 2do plano)"]
        V1["Arranque del juego\n(#loading-screen)"]
        V2["Carga del mapa\n(mapLoading.js)"]
    end

    subgraph CapaB["Capa B · 3D en tiempo real (mapa y GPU ya listos)"]
        C1["Intro del avión · 4.2 s\n(planeIntroCinematic.js)"]
        C2["Extracción de ganadores · 10.5 s\n(victoryCinematic.js)"]
    end

    V1 -->|cargaLista| Lobby["Lobby 3D"]
    Lobby -->|JUGAR / GAME_STARTED| V2
    V2 -->|matchDrawable + mapReady| C1
    C1 -->|4.2 s o Espacio| Juego["Partida normal"]
    Juego -->|game_over| C2
    C2 -->|10.5 s o Saltar| Resumen["gameoverScreen"]
    Resumen -->|returned_to_lobby| Lobby
```

### Regla de oro de rendimiento
- **Durante cargas (`#loading-screen` y `mapLoading.js`):** únicamente **Capa A (`<video>`)**, decodificada en el proceso de media/GPU del navegador, con `poster` inmediato de las imágenes actuales (`splash*.jpg` y `.webp` de carga) como respaldo instantáneo.
- **Con el mapa ya en GPU (`gpuReady === true`):** únicamente **Capa B (Three.js)**, con cero asignaciones `new THREE.*` por fotograma y reutilizando los modelos y avatares ya calentados.

---

## Diseño detallado por componente

### 1. Soporte de video en el servidor Rust (`rust/cocora-server/src/archivos.rs`)

Cambios mínimos y aislados en el servidor de estáticos:

1. **Tipos MIME en `tipo(extension)`:**
   - `"mp4" => "video/mp4"`
   - `"webm" => "video/webm"`
2. **No comprimir video en `comprimidos.rs`:** verificar que `se_comprime()` devuelva `false` para `mp4` y `webm` (ya vienen comprimidos; aplicar gzip/brotli rompe `Range` y desperdicia CPU).
3. **Soporte HTTP `Range` (`bytes=start-end`) en `mandar_archivo()`** (solo para archivos no comprimidos):
   - Cabecera `Accept-Ranges: bytes` en respuestas sin `Content-Encoding`.
   - Si llega cabecera `Range`:
     - Parsear rango simple `bytes=A-B`, `bytes=A-` o `bytes=-N` (sufijo). Si hay múltiples rangos o formato inválido, responder el archivo completo `200 OK` o `416 Range Not Satisfiable` si está fuera de `[0, len - 1]` (con `Content-Range: bytes */<len>`).
     - Abrir el archivo con `tokio::fs::File`, hacer `seek(SeekFrom::Start(start))` y envolver con `AsyncReadExt::take(end - start + 1)` antes de pasarlo a `ReaderStream::with_capacity(_, TROZO)`.
     - Responder `StatusCode::PARTIAL_CONTENT` (`206`) con `Content-Range: bytes {start}-{end}/{len}` y `Content-Length: {end - start + 1}`.
   - Mantiene intactos `ETag`, `If-None-Match` (`304`) y `Cache-Control` (`/v/<versión>/` inmutable 1 año).

### 2. Capa A — Video de arranque (`client/index.html`)

- **Ubicación de archivos:** `client/assets/video/boot.mp4` (H.264 baseline/main, `+faststart`, 1280×720, 30 fps, ~2.5–3.5 MB) y opcionalmente `boot.webm` (VP9, ~1.8–2.5 MB). Si el archivo no existe todavía en disco, el `<video>` falla en silencio y queda visible el `splash*.jpg` actual sin ningún error visible.
- **Comportamiento en `#loading-screen`:**
  - Elemento `<video id="ls-video" class="ls-video" autoplay muted loop playsinline preload="auto">` dentro de `#loading-screen`, debajo de la viñeta (`::before`), el logo y la barra de progreso.
  - Se respeta `localStorage` (`cocora.settings.v1` → `cinematics === false`) y el parámetro `?sincinematicas`: si está desactivado o el usuario tiene `prefers-reduced-motion: reduce`, **no se asigna `src`** (0 bytes descargados).
  - Transición `opacity: 0 → 1` solo al disparar `playing` (evita destello negro).
  - En `window.__loading.done()`: se pausa (`video.pause()`), se limpia `src` y se llama `video.load()` tras el fundido (`0.6 s`) para liberar por completo el buffer del decodificador de video de la GPU.
  - **Prioridad de red:** el video de arranque no debe retrasar la descarga de los módulos JS críticos; el `<link rel="preload">` de `splash*.jpg` se mantiene y el `<video>` arranca con `preload="metadata"` o se asigna tras el primer `requestAnimationFrame` para no competir con `main.js` en conexiones lentas.

### 3. Capa A — Video en carga de mapa (`client/js/ui/mapLoading.js`)

- **Catálogo de clips por tema/mapa** (`LOADING_VIDEOS` en `mapLoading.js`):
  - `plane` (usado cuando el mapa/modo empieza en avión: Battle Royale en `cocora` o `malecon_rio`): `/assets/video/load_plane.webm` / `.mp4` (~6–10 s en bucle, ≤ 3 MB: toma aérea del AC-130/Chinook atravesando nubes o bodega con luz roja).
  - `zombies` (tema `'zombies'`): `/assets/video/load_zombis.webm` / `.mp4` (opcional; si no existe, cae automáticamente a las fotos de `assets/ui/carga/zombis/`).
  - Resto de mapas/modos sin clip propio: siguen usando las 10 fotos `.webp` actuales sin cambio alguno.
- **Contrato de `mapLoading.show(mapName, mapId, theme, opts)`:**
  - Nuevo parámetro opcional `opts = { videoKey?: string | null, enabled?: boolean }`.
  - **Regla anti-bloqueo:** `mapLoading.show()` **nunca espera** a que el video termine de cargar ni decodificar para resolver su promesa; la promesa sigue resolviéndose apenas se pinta la primera foto (`painted(layers[0])`), y el video entra con fundido (`opacity: 0 → 1`) sobre la foto en cuanto dispara `canplay`/`playing`. Así el inicio de `world.buildFromSeedAsync` jamás se retrasa ni 1 ms.
  - Al llamar `mapLoading.hide()`: `video.pause()`, se retira `src` y `video.load()` tras ocultar para liberar memoria inmediatamente antes del primer cuadro 3D.

### 4. Interfaz y controlador compartido de cinemáticas 3D (`client/js/ui/cinematicOverlay.js`)

Módulo ligero (mismo enfoque DOM autocontenido que `createKillcamUi()` en `killcam.js`):
- **Estilo visual:**
  - Barras cinematográficas superior e inferior (*letterbox* `7vh` en escritorio, `4vh` en móvil) con transición suave (`0.35 s`).
  - Placa de título táctico inferior-izquierda o superior-izquierda: etiqueta corta (`kicker`, p. ej. `DESPLIEGUE AÉREO · AC-130J GHOSTRIDER` o `EXTRACCIÓN · CAMPEÓN DEL COCORA`), título principal (`Valle del Cocora` / nombre del ganador o escuadra) y subtítulo (clima/hora o lista de bajas de la escuadra).
  - Indicador discreto inferior-izquierdo / táctil: `[ESPACIO] SALTAR` (en extracción: `[ESPACIO] VER RESUMEN`).
  - Clase global `body.cinematic-on`: oculta `#hud-screen`, `#damage-indicator`, `#damage-flash`, `#storm-vignette` y `#target-hud` sin mutar sus clases `hidden` internas (al quitar `body.cinematic-on`, el HUD vuelve exactamente al estado que tenía).
- **API pública:**
  ```js
  const overlay = createCinematicOverlay({ onSkip });
  overlay.show({ kicker, title, subtitle, skipLabel, accent }); // accent: 'gold' | 'cyan' | 'red'
  overlay.setCaption({ kicker, title, subtitle });
  overlay.setProgress(0..1);
  overlay.hide();
  ```
- **Limpieza de listeners:** registra `keydown` (`Space`, `Escape`) y botón táctil solo mientras está activo.

### 5. Capa B — Cinemática 3D de intro del avión (`client/js/player/planeIntroCinematic.js`)

#### Cuándo se activa
- En `matchDrawable()` ([main.js](../../../client/js/main.js#L714)), inmediatamente después de `mapLoading.hide()` y `net.mapReady()`, si se cumplen todas estas condiciones:
  1. `getSettings().cinematics !== false` y no existe `?sincinematicas`.
  2. `planeState?.active` y `localPlayer.state === PLAYER_STATE.PLANE` y `!practiceMatch && !testFieldMatch`.
  3. `(planeState.elapsed ?? 0) < 2.0` (no se reproduce si el jugador reconectó tarde a medio vuelo).

#### Guion de cámara (`INTRO_DURATION_S = 4.2`)
Todos los puntos se calculan en el **marco local de la aeronave** mediante `world.getPlaneSmoothAnchor(lx, ly, lz, out)` (ya existente y sincronizado con la posición interpolada del avión), con vectores reutilizables a nivel de módulo (cero asignaciones por cuadro):

| Tramo | Tiempo | Encuadre (marco local de la aeronave) | Qué ve el jugador |
|---|---|---|---|
| **1. Acercamiento exterior** | `0.0 – 1.6 s` | De `(16, 4.5, 19)` a `(11, 2.2, -9)` mirando a `(0, 0.4, 2)` | Silueta completa del AC-130J o CH-47F con rotores/hélices girando, estela y el Valle del Cocora o Gran Malecón debajo. Placa con mapa, modo y aeronave. |
| **2. Entrada por la rampa** | `1.6 – 3.2 s` | De `(0.3, 0.5, -13.5)` a `(0, 0.65, -3.2)` mirando a `(0, 0.35, 3.5)` | La cámara atraviesa la rampa trasera abierta y recorre la bodega iluminada mostrando a los soldados reales sentados en sus asientos (`seatIndex`). |
| **3. Transición a control** | `3.2 – 4.2 s` | Interpolación cúbica (`viewBlendEase`) hacia la posición real de `cabin_third` (`rig.cameraInteriorAnchor`) y el `fov` normal | Empalme sin salto visual con la vista interactiva; se retiran las barras letterbox y aparece el HUD con «[ESPACIO] SALTAR». |

- **Ajuste por aeronave:** `PLANE_INTRO_SHOTS` define coordenadas propias para `ac130` y `ch47` (la altura de la rampa y el largo del fuselaje difieren ligeramente entre ambos).
- **Integración con el vuelo y el jugador:**
  - Durante los `4.2 s`, `world.update(...)`, `net.updateInterpolation(...)`, `updateGameAudio(dt)` y el envío de red siguen corriendo normalmente.
  - Si el jugador pulsa `Espacio` (para saltar) o `Escape`, la intro se cancela en ese mismo cuadro (`stop()`), `body.cinematic-on` desaparece y, si pulsó `Espacio`, el salto funciona normal (o primer `Espacio` cancela la intro si aún faltaban > 0.5 s para evitar saltos accidentales). Recomendado: **primer `Espacio` o `Escape` salta la cinemática**, y el jugador decide con calma cuándo tirarse del avión.
  - Si el estado del jugador deja de ser `PLAYER_STATE.PLANE` (por ejemplo, forzado al final de ruta), `stop()` se ejecuta automáticamente.

### 6. Capa B — Cinemática 3D de extracción de ganadores (`client/js/player/victoryCinematic.js`)

#### Zonas seguras de extracción (`client/js/world/extractionSpots.js`)
Módulo puro en el cliente (no requiere puerto en Rust). Define para cada mapa de `MAP_IDS` entre 1 y 3 zonas despejadas para aterrizaje/estacionario del CH-47F Chinook (`radio libre ≥ 14 m`, sin techo ni árboles encima):

| Mapa (`mapId`) | Zonas candidatas propuestas (ajustadas con `test/extractionSpots.test.js`) |
|---|---|
| `cocora` | Plaza central de Salento, claro del monumento COCORA, pradera abierta junto al puente principal |
| `malecon_rio` | Explanada abierta del sector Central frente al río, plazoleta Norte, muelle Sur |
| `pueblo_atomico` | Intersección principal de las calles del centro |
| `carguero` | Proa/cubierta abierta libre de pilas altas (o estacionario sobre la cubierta con rampa al ras) |
| `castillo_san_felipe` | Explanada superior/exterior abierta del baluarte |

- Función `pickExtractionSpot(map, anchorPos)`:
  1. Evalúa las zonas candidatas del `map.mapId` usando `map.getGroundHeightAt(x, z)` y verificando ausencia de colisionadores sólidos altos en el radio de aterrizaje (`map.spatial.queryNear`).
  2. Elige la zona válida más cercana a `anchorPos` (posición del ganador).
  3. Como respaldo genérico para mapas futuros: busca en espiral alrededor de `(0, 0)` o de `anchorPos` un claro sin techo.
- **Prueba dedicada (`test/extractionSpots.test.js`):** genera los 5 mapas reales con varias semillas y verifica que todo punto devuelto por `pickExtractionSpot` está en tierra firme (sobre `waterLevel`), dentro de límites y libre de obstáculos en el volumen de descenso del helicóptero.

#### Caché de apariencia de participantes (cero cambios en `game_over` de Rust)
- En `main.js`, se mantiene un mapa ligero `matchRoster` (`Map<playerId, { name, character, weapon, weaponSkins, team }>`) alimentado en `onGameStarted` (desde `data.players`) y actualizado en `onLobbyState` / `net.remotePlayers`.
- Al llegar `onGameOver(data)`:
  - Determina los ganadores (`resolveWinners(data, matchRoster, localPlayer)`):
    - Battle Royale / Carrera de armas: 1 ganador (`data.winnerId`).
    - Equipos / Resurgimiento / CTF: los miembros del bando `data.teams.winner` ordenados por bajas (máximo 4 en pantalla para que quepan en la rampa del Chinook).
    - Modo Zombie: si hubo victoria (o todos los jugadores humanos participantes si se decide celebrar fin de partida exitosa); en derrota total de Zombies o empate en modos por equipos, **no** se corre extracción y se muestra `gameoverScreen` directo.
  - Si algún personaje de un ganador no estaba cargado aún en `soldierAvatar.js`, cae de inmediato al soldado base ya en memoria (nunca bloquea esperando descargas de red).

#### Reutilización del CH-47F Chinook sin compilación de shaders
- En `victoryCinematic.start(...)`:
  1. Oculta los avatares vivos/muertos de la partida (igual que `killcam.js`, guardando su estado previo para restaurar) y apaga el cilindro de tormenta si tapa el encuadre (`stormMesh.visible = false`, restaurado en `stop()`).
  2. Activa `world.planeMesh` seleccionando explícitamente el rig `'ch47'` (`world.selectAircraftRig('ch47')`), que **ya está en la escena y precalentado por `gpuWarmUp`**. Guarda su transform/visibilidad previa.
  3. Crea entre 1 y 4 avatares temporales con `createVoxelAvatar` en un `THREE.Group` propio (`victoryGroup`) añadido a `scene`, vestidos con las skins y armas de los ganadores.
  4. Posiciona los avatares en formación mirando al horizonte / hacia el helicóptero en `spot` (orientados hacia un eje despejado `heading`).

#### Guion de cámara y animación (`VICTORY_DURATION_S = 10.5`)

| Fase | Tiempo | Helicóptero (CH-47F) | Ganadores (avatares) | Cámara y UI |
|---|---|---|---|---|
| **1. Llegada** | `0.0 – 2.8 s` | Desciende en diagonal desde `(+32 m atrás, +22 m alto)` hasta estacionario a `0.5 m` sobre el suelo en `spot`; `setThrottle(1.0)`, `setDoorsOpen(false)`. Emite partículas de polvo del pool de `world`. | En tierra en formación en V (`1–4` soldados), mirando hacia el frente/helicóptero en postura de combate (`IDLE` armado). | Contrapicado lento girando frente a los ganadores mientras entra el Chinook detrás. Placa: `¡CAMPEÓN DEL COCORA!` / `¡ESCUADRA GANADORA!` + nombres. |
| **2. Embarque** | `2.8 – 6.2 s` | Mantiene estacionario suave con ligero cabeceo (`sin(t)`) y abre la rampa hidráulica (`setDoorsOpen(true)`). | Corren por turnos (`0.35 s` de desfase) hacia la rampa (`MOVE_MODE.RUN`), suben por el plano inclinado de la rampa hasta los puestos dentro de la bodega y se giran mirando hacia afuera. | Plano lateral-trasero siguiendo a los ganadores subir la rampa iluminada. |
| **3. Saludo en rampa** | `6.2 – 8.2 s` | Empieza a levantar la nariz y a cerrar la rampa (`setDoorsOpen(false)` a los `7.4 s`), aumentando potencia. | El líder hace un gesto de victoria (`emote` o arma en alto) desde la bodega mientras los compañeros flanquean. | Plano medio desde la popa mirando al interior de la bodega con los nombres y bajas de cada ganador. |
| **4. Despegue y resumen** | `8.2 – 10.5 s` | Asciende e inclina el morro hacia adelante alejándose sobre el Valle / Malecón. | Permanecen dentro de la bodega acompañando el `matrixWorld` del Chinook. | Plano general desde tierra viendo al Chinook alejarse en el cielo. A los `9.2 s` aparece con fundido `gameoverScreen` (`lobby.renderGameOver`) sobre la escena 3D. |

#### Reglas de corte y seguridad
- `Space`, `Escape` o botón «Ver resumen» terminan la cinemática de inmediato (`stop()`) y muestran `gameoverScreen`.
- `onReturnedToLobby()`, `leaveMatchToLobby()` o un nuevo `onGameStarted()` llaman `victoryCinematic.stop()`, eliminan `victoryGroup` (disponiendo los avatares temporales sin liberar geometrías/materiales compartidos, siguiendo `world.disposeObjectTree`), restauran `world.planeMesh.visible = false` y `stormMesh.visible = true`.
- Si `leftMatch === true` (el jugador salió antes al lobby), no se dispara.
- Si `practiceMatch` o `testFieldMatch`, no se dispara.

---

## Integración en `main.js` y `settings.js`

### 1. Ajuste de usuario (`client/js/core/settings.js` y `client/js/ui/settingsMenu.js`)
- En `DEFAULT_SETTINGS`:
  - `cinematics: true` («Cinemáticas de carga, avión y extracción»).
- En `settingsMenu.js`: interruptor en la sección de Gráficos / Juego.
- En URL (`main.js`):
  - `?sincinematicas` → desactiva todas las cinemáticas (útil para Playwright E2E y mediciones de rendimiento).
  - `?cinematica=extraccion` o `?cinematica=intro` (con `?debug` o en Práctica via consola `F2`: comando `cinematica intro` / `cinematica extraccion`) → permite disparar y revisar cualquiera de las dos cinemáticas 3D al instante sin jugar una partida entera.

### 2. Hooks exactos en `client/js/main.js`
1. **En el bucle de fotograma (`animate`, justo donde hoy está `killcam`):**
   ```js
   const cinematicActive = planeIntro.active || victoryCinematic.active;
   if (planeIntro.active) planeIntro.update(dt);
   else if (victoryCinematic.active) victoryCinematic.update(dt);
   ```
2. **En `pickRenderViewer` y `updateNearPlane`:**
   - Pasar `killcam.active || droneControl.viewOnDrone() || cinematicActive` para que el recorte (`maleconCulling`, `instanceCulling`, `avatarLod`, `horizonCulling`) y las sombras sigan a la cámara cinematográfica en vez de quedarse en la posición vieja del jugador.
   - En `updateNearPlane`: cuando `cinematicActive`, usar vista `'open'` (o `'cabin'` en el tramo interior de la intro) para evitar Z-fighting al alejarse el Chinook en el despegue.
3. **En `matchDrawable()`:**
   - Llamar `planeIntro.tryStart({ planeState, localPlayer, world, map: currentMap, modeLabel })`.
4. **En `onGameOver(data)`:**
   - Guardar el objeto `summaryArgs` para `lobby.renderGameOver(...)`.
   - Si aplica extracción (`victoryCinematic.canRun(data, ...)`), arrancar `victoryCinematic.start(...)` pasándole un callback `onShowSummary()` que ejecuta `lobby.renderGameOver(...)` a los `9.2 s` o al pulsar Saltar.
   - Si no aplica (empate, derrota en Zombies, práctica, `?sincinematicas`, `cinematics: false`, `leftMatch`), llamar `lobby.renderGameOver(...)` inmediatamente como hoy.
5. **En `onReturnedToLobby()`, `leaveMatchToLobby()`, `onGameStarted()`:**
   - Llamar `planeIntro.stop()` y `victoryCinematic.stop()`.

### 3. Audio durante las cinemáticas
- **Intro del avión:** reutiliza el sonido de motores/viento existente (`ambienceState.planeDistance` y `inPlane` ya calculados desde `camera.position`), añadiendo un golpe suave/whoosh opcional al cambiar de plano.
- **Extracción final:**
  - `audio.playVictory()` (si ganó) o música épica corta al arrancar la extracción.
  - Sonido de rotor de helicóptero posicionado en la ubicación del Chinook (`ambienceState.planeDistance` leyendo la distancia de `camera.position` al Chinook de extracción).
- **Videos de carga:** `muted` por defecto en navegador; si el usuario ya interactuó (p. ej. al pulsar *JUGAR* para cargar mapa), el video de `mapLoading.js` sí puede reproducir sonido ambiental suave respetando `getSettings().volMaster * getSettings().volAmbience`.

---

## Generación de los videos de carga (`tools/capture_cinematics.mjs`)

Para mantener la estética 100 % coherente con el juego (sin mezclar material ajeno ni problemas de licencias), los videos de Capa A se graban desde el propio motor:
- Script `tools/capture_cinematics.mjs` (similar a `tools/capture_cargas.mjs`):
  - Abre el juego en Playwright con GPU en una ruta/cámara de grabación (p. ej. sobrevuelo cinematográfico del Valle del Cocora y el AC-130/Chinook entre nubes).
  - Graba frames o usa `MediaRecorder` / captura controlada y codifica con `ffmpeg`:
    - `client/assets/video/boot.mp4` (`libx264 -crf 25 -movflags +faststart -an`, 1280×720, 30 fps, ~8 s, ≤ 3.5 MB)
    - `client/assets/video/boot.webm` (`libvpx-vp9 -crf 34 -b:v 0 -an`, ≤ 2.5 MB)
    - `client/assets/video/load_plane.mp4` / `.webm` (~6 s en bucle limpio, ≤ 2.5 MB)
- Los videos finales van en `client/assets/video/` (o si se decide no versionar binarios grandes, se sirven con fallback automático a las imágenes actuales).

---

## Mapa de archivos nuevos y modificados

### Archivos nuevos
| Archivo | Responsabilidad |
|---|---|
| `client/js/ui/cinematicOverlay.js` | Barras letterbox, placa táctica, botón/tecla Saltar y clase `body.cinematic-on` |
| `client/js/player/planeIntroCinematic.js` | Secuencia 3D de `4.2 s` del avión (exterior → rampa → cabina → control) |
| `client/js/player/victoryCinematic.js` | Secuencia 3D de `10.5 s` de extracción de ganadores en CH-47F Chinook |
| `client/js/world/extractionSpots.js` | Catálogo y selector de zonas despejadas de extracción por mapa |
| `tools/capture_cinematics.mjs` | Herramienta para grabar y comprimir `boot.*` y `load_plane.*` desde el motor |
| `test/cinematics.test.js` | Pruebas unitarias puras (curvas de cámara, cancelación, selección de ganadores, fallback sin video) |
| `test/extractionSpots.test.js` | Prueba sobre los 5 mapas reales verificando suelo firme y radio libre sin colisiones |

### Archivos modificados
| Archivo | Cambio |
|---|---|
| `client/js/main.js` | Integrar `planeIntro`, `victoryCinematic`, `matchRoster`, `pickRenderViewer`, `updateNearPlane`, comandos de consola `F2` y `?sincinematicas` |
| `client/js/world/world.js` | Exponer `selectAircraftRig(type)` y helper limpio para posicionar/animar el CH-47F en modo cinemática sin pisar el estado de vuelo |
| `client/js/core/settings.js` | Agregar `cinematics: true` a `DEFAULT_SETTINGS` y sanitización |
| `client/js/ui/settingsMenu.js` | Control de activar/desactivar cinemáticas |
| `client/js/ui/mapLoading.js` | Soporte opcional de `<video>` en segundo plano sobre la foto base sin retrasar `show()` |
| `client/index.html` | `<video id="ls-video">` con fallback instantáneo a `splash*.jpg` y liberación en `done()` |
| `rust/cocora-server/src/archivos.rs` | MIME `video/mp4` y `video/webm` + soporte HTTP `Range` (`206 Partial Content` / `416`) |
| `test/rustServidorHttp.test.js` | Pruebas de `Content-Type` de video y respuestas `206` / `416` |
| `client/novedades.json`, `CAMBIOS.md`, `CLAUDE.md` | Novedad para jugadores, registro de cambios y fila de dependencias |

### Archivos que NO se tocan en v1
- Todo `shared/` (sin impacto en determinismo ni en `cocora-wasm`).
- Todo `rust/cocora-sala/` (las 85 partidas congeladas siguen idénticas bit a bit).

---

## Plan de pruebas y criterios de aceptación

1. **Pruebas automáticas:**
   - `node --test test/cinematics.test.js test/extractionSpots.test.js`
   - `cargo test --locked -p cocora-server --manifest-path rust/Cargo.toml`
   - `node --test test/rustServidorHttp.test.js` (verifica `Accept-Ranges: bytes`, `206 Partial Content`, `416`, MIME `mp4`/`webm`)
   - `npm run lint`, `npm run typecheck` y `npm run test:e2e` (verificar que los E2E no se rompen; usar `?sincinematicas` o saltar automáticamente si el test espera saltar del avión al instante).
2. **Prueba de no bloqueo (criterio crítico):**
   - Medir `window.__boot.marks` (`recursos`, `mundo`, `cargaLista`) y duración de `buildMatchMap` con y sin `<video>` activo en Chrome con CPU ×4: la diferencia debe ser **≤ 50 ms** y el video debe reproducirse a ≥ 24 fps sin congelarse mientras avanza la barra de carga.
3. **Prueba visual en los 5 mapas y modos:**
   - **Arranque:** se ve `splash.jpg` inmediato → entra video suave → al terminar la carga se pausa y libera memoria.
   - **Intro avión:** probado con `AC-130J` y `CH-47F` en Valle del Cocora y Gran Malecón (día y noche); salto inmediato con `Espacio` sin artefactos.
   - **Extracción final:** probada con 1 ganador (BR) y 4 ganadores (Equipos/Resurgimiento) en los 5 mapas; el Chinook no atraviesa edificios ni árboles, los avatares suben la rampa sin flotar ni hundirse, y al saltar o terminar aparece `gameoverScreen` intacto.
   - **Casos borde:** reconectar a mitad de partida, abandonar al lobby en medio de la extracción, empezar una nueva partida mientras termina la extracción, `?sincinematicas` y ajuste apagado en Ajustes.

---

## Fases de implementación sugeridas

1. **Fase 1 — Infraestructura + Intro 3D del avión:** `cinematicOverlay.js`, `settings.js`/`settingsMenu.js`, `planeIntroCinematic.js`, integración en `main.js`, comando de consola `cinematica intro` y pruebas base.
2. **Fase 2 — Extracción 3D de ganadores:** `extractionSpots.js`, helper de rig CH-47F en `world.js`, `victoryCinematic.js`, `matchRoster` en `main.js`, comando `cinematica extraccion` y `test/extractionSpots.test.js`.
3. **Fase 3 — Cinemáticas `<video>` sin bloqueo:** MIME + HTTP `Range` en `rust/cocora-server/src/archivos.rs`, `<video>` en `client/index.html` y `client/js/ui/mapLoading.js`, herramienta `tools/capture_cinematics.mjs` y pruebas HTTP + benchmark de carga.
