# Modo Resurgimiento y escenario «Pueblo atómico» — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Modo PVP Resurgimiento (reaparecer hasta que acabe el tiempo, gana la escuadra con más bajas, sin tormenta) en un escenario pequeño propio, «Pueblo atómico», hecho con el City Kit Suburban de Kenney.

**Architecture:** Un `mapId` viaja junto a la semilla; `generateMapSteps(seed, mapId)` devuelve el valle de siempre o un escenario con la misma forma de objeto, en el mismo marco de 640 × 640 m (llanura, pueblo al centro, paredes invisibles). El modo vive en `this.teamMatch` con `kind: 'resurgence'`, para que todo lo que ya mira `this.teamMatch` (aliados, metas de bots, vehículos, salida de la sala) siga sirviendo.

**Tech Stack:** Node ESM + Socket.IO (servidor autoritativo a 20 Hz), three.js 0.187 en el cliente, `node:test`, gltf-transform + meshoptimizer en las herramientas, Recast (navegación de bots).

**Spec:** `docs/superpowers/specs/2026-12-15-resurgimiento-design.md`

## Global Constraints

- El valle no cambia: `test/mapFingerprint.test.js` da el mismo resultado antes y después (hoy falla en Linux por una diferencia de máquina; comparar el resultado, no el «pass»).
- Ids de mapa: `'cocora'` (por defecto) y `'pueblo_atomico'`.
- Escuadras: los bandos `'A'` y `'B'` de `shared/teamMode.js`. Tamaño 2, 3 o 4 (por defecto 4), rellenas con bots.
- Duración: 300, 600 o 900 s (por defecto 600). Reaparición: 5000 ms. Aviso de borde: a 10 m.
- Ganador: más bajas; empate → menos muertes; sigue igual → empate (`null`).
- Una muerte propia, por caída o del entorno no suma baja a nadie; sí suma muerte a la escuadra de la víctima.
- Sin revivir, sin fuego amigo, sin tormenta, sin avión, sin fauna, sin drones ni paquetes aéreos.
- Terreno del escenario: llano a `WATER_LEVEL + 3` m o más. Área jugable ≈ 160 × 160 m. Casas de Kenney ×10, sólidas y no destructibles.
- Distribución del pueblo fija; la semilla solo cambia el botín.
- Textos al jugador en español. Créditos en `client/assets/models/CREDITOS.md` (Kenney, CC0).
- Repo en Windows con `core.autocrlf`: añadir con `git -c core.autocrlf=true add`, salvo archivos que ya están en CRLF en el repo. **No se comitea sin que Dairo lo pida**: los pasos «Revisión» corren lint y pruebas en vez de comitear.

## Review Focus

1. Entrar a mitad de partida en Resurgimiento: el cliente debe armar el escenario (no el valle) y ver el marcador → prueba en Task 4.
2. Un bot que reaparece debe olvidar su objetivo y su ruta anteriores (si no, corre hacia donde murió) → prueba en Task 7.
3. Morir justo cuando se acaba el tiempo: no debe reaparecer después de la pantalla final ni sumar después del fin → prueba en Task 7.
4. Pasar de Resurgimiento a Battle Royale en la misma sala: el siguiente mapa vuelve a ser el valle → prueba en Task 4.
5. Una granada o un vehículo lanzado contra el borde: no puede salir del área jugable → prueba en Task 3.

---

### Task 1: `mapId` y registro de mapas

**Files:**
- Create: `shared/map/mapRegistry.js`
- Modify: `shared/mapData.js` (reexportar)
- Test: `test/mapRegistry.test.js`

**Interfaces:**
- Produces: `MAP_IDS = ['cocora', 'pueblo_atomico']`, `DEFAULT_MAP_ID = 'cocora'`, `isMapId(v): boolean`, `normalizeMapId(v): string` (desconocido → `'cocora'`), `mapKey(seed: number, mapId: string): string` (`'cocora:7'`), `generateMapSteps(seed, mapId)` (generador), `generateMap(seed, mapId)`. Todo mapa devuelto lleva `mapId`.

- [ ] **Step 1: Pruebas** `mapRegistry: el valle por el registro es el mismo de siempre` (para la semilla 7, cada propiedad de datos de `generateMap(7, 'cocora')` tiene el mismo hash JSON que la de `generateCocoraMap(7)`, y `mapId === 'cocora'`); `mapRegistry: id desconocido → valle` (`normalizeMapId('x') === 'cocora'`, `normalizeMapId(undefined) === 'cocora'`); `mapRegistry: claves distintas por mapa` (`mapKey(7,'cocora') !== mapKey(7,'pueblo_atomico')`).
- [ ] **Step 2:** `node --test test/mapRegistry.test.js` → falla (no existe el módulo).
- [ ] **Step 3:** Implementar; `'pueblo_atomico'` llama a `generatePuebloAtomicoSteps` (Task 3): mientras no exista, el registro lo importa de forma diferida y la prueba solo usa `'cocora'`.
- [ ] **Step 4:** La prueba pasa; `npx eslint shared/map/mapRegistry.js test/mapRegistry.test.js` limpio.

### Task 2: Herramienta que hornea el pueblo

**Files:**
- Create: `tools/bake_scenarios.mjs`, `shared/map/scenarios/puebloAtomico.data.js` (generado), `client/assets/models/scenarios/pueblo_atomico/*.glb` (generados)
- Modify: `package.json` (script `"escenarios": "node tools/bake_scenarios.mjs"`), `client/assets/models/CREDITOS.md`
- Test: `test/puebloAtomicoData.test.js`

**Interfaces:**
- Produces: `PUEBLO_ATOMICO_MODELS: Record<string, { file: string, dims: [number, number, number], boxes: number[][] }>` — `dims` en metros ya escalados (×10), base en y = 0, centrado en XZ; `boxes` = cajas de colisión `[x0, y0, z0, x1, y1, z1]` en coordenadas del modelo.
- Entrada: carpeta `Modelos 3D/Elementos 3D/Escenarios/pueblo_atomico/` con los GLB de Kenney (`building-type-*.glb`, `fence*.glb`, `tree-*.glb`, `driveway-*.glb`, `path-*.glb`, `planter.glb`) y `License.txt`.

- [ ] **Step 1: Pruebas** `puebloAtomicoData: cada modelo tiene archivo, medidas a escala y cajas` (todas las casas `building-type-*` con `dims[0]` entre 8 y 16 m y al menos una caja; cada caja dentro de `dims` con 0,05 m de margen; cada `file` existe en `client/assets/models/scenarios/pueblo_atomico/`).
- [ ] **Step 2:** La prueba falla (no hay datos).
- [ ] **Step 3:** `tools/bake_scenarios.mjs`: escala ×10, `dedup` + `weld` + `meshopt`, conserva la textura `colormap` (una sola, compartida). Cajas: una caja con la envolvente del modelo; para casas en L (bounding box con más de 35 % vacío en planta, medido con una rejilla de 0,5 m sobre los triángulos) partir en 2–3 cajas por la rejilla. Escribe el `.data.js` con cabecera «GENERADO por tools/bake_scenarios.mjs».
- [ ] **Step 4:** `npm run escenarios`; la prueba pasa; lint limpio.
- [ ] **Step 5:** Créditos: fila de Kenney City Kit Suburban (CC0) en `CREDITOS.md`.

### Task 3: Generador del escenario «Pueblo atómico»

**Files:**
- Create: `shared/map/scenarios/puebloAtomico.js`
- Modify: `shared/map/mapRegistry.js`
- Test: `test/puebloAtomico.test.js`

**Interfaces:**
- Consumes: `PUEBLO_ATOMICO_MODELS` (Task 2); el índice espacial de colisionadores que usa el valle (`colliders.queryNear`, mismo tipo que en `shared/map/buildings.js`).
- Produces: `generatePuebloAtomicoSteps(seed)` → objeto con **las mismas claves** que `generateCocoraMapSteps` (listas vacías donde no aplica) más `mapId: 'pueblo_atomico'`, `playBounds: { minX, maxX, minZ, maxZ }`, `spawnPoints: { x, z, yaw }[]`, `teamBases: { A: { x, z }, B: { x, z } }`, `scenarioPieces: { model: string, x, z, yaw }[]` (lo que dibuja el cliente). Constantes exportadas: `PUEBLO_GROUND_Y` (≥ `WATER_LEVEL + 3`), `PUEBLO_HALF = 80`.

- [ ] **Step 1: Pruebas**
  - `puebloAtomico: misma forma que el valle` (mismas claves que `generateCocoraMap(7)`, y las funciones son funciones).
  - `puebloAtomico: sin agua en el área jugable` (rejilla de 4 m dentro de `playBounds`: `isInWater(x, PUEBLO_GROUND_Y + 0.5, z) === false` y `getGroundHeightAt(x, z) ≈ PUEBLO_GROUND_Y` fuera de las casas).
  - `puebloAtomico: reapariciones y bases dentro y libres` (12–16 `spawnPoints`; cada punto y cada base dentro de `playBounds` a ≥ 6 m del borde y sin colisionador a menos de 0,6 m).
  - `puebloAtomico: el borde no se cruza` (`resolveSlidingHorizontal` desde dentro hacia fuera, a pie y a 8 m de altura, termina dentro; una granada lanzada hacia el borde con `shared/grenade.js` no queda fuera de `playBounds`).
  - `puebloAtomico: fijo salvo el botín` (`scenarioPieces` y `colliders` iguales para semillas 7 y 99; `lootSpawns` distintos).
- [ ] **Step 2:** Fallan.
- [ ] **Step 3:** Implementar: suelo llano a `PUEBLO_GROUND_Y` en `heightGrid`/`surfaceGrid` del mismo tamaño que el valle; cuadrícula de calles de 2 × 3 manzanas en ±70 m con 14–20 casas (yaw mirando a la calle) más cercas, árboles y caminos del kit; colisionadores de las cajas de Task 2 rotadas; cuatro paredes invisibles de 30 m de alto en `±PUEBLO_HALF`; `lootSpawns` con el RNG de la semilla en patios, calles y porches; puntos de reaparición repartidos por el perímetro interior; bases A y B en lados opuestos (norte/sur). Cajas de agua del río: el suelo alto ya las anula (no tocar `getWaterProfileAt`).
- [ ] **Step 4:** Pasan; `test/mapRegistry.test.js` sigue en verde; lint limpio.

### Task 4: Servidor y red llevan el `mapId`

**Files:**
- Modify: `server/gameRoom.js`, `server/room/lobby.js`, `server/nav/navService.js`, `server/nav/navWorker.js`, `server/index.js` (`/api/next-seed` devuelve `{ seed, mapId }`)
- Test: `test/mapIdFlow.test.js`

**Interfaces:**
- Consumes: Task 1.
- Produces: en la sala `this.mapId` y `this.nextMapId` (por defecto `'cocora'`); `setNextMapId(mapId)`; `navService.request(seed, mapId)` / `getNav(seed, mapId)` con clave `mapKey`; `navWorker` recibe `{ seed, mapId }`. `mapId` en `LOBBY_STATE` (`nextMapId`), `GAME_STARTED`, `JOINED_MIDGAME` y en el reinicio de ronda de Equipos.

- [ ] **Step 1: Pruebas** (sala falsa como en `test/teamMode.test.js`):
  - `mapIdFlow: la sala anuncia el próximo mapa y la partida lo usa` (`setNextMapId('pueblo_atomico')` → `lobbyState().nextMapId === 'pueblo_atomico'`; al empezar, `room.map.mapId === 'pueblo_atomico'` y `GAME_STARTED.mapId` igual).
  - `mapIdFlow: quien entra a mitad recibe el mapa` (`JOINED_MIDGAME.mapId === 'pueblo_atomico'`).
  - `mapIdFlow: volver a Battle Royale vuelve al valle` (tras una partida de Resurgimiento, `startGame({})` deja `room.map.mapId === 'cocora'`).
  - `mapIdFlow: la navegación se pide por mapa` (servicio falso: `request` recibe `(seed, 'pueblo_atomico')`).
- [ ] **Step 2:** Fallan.
- [ ] **Step 3:** Implementar. `prepareNextMap`/`takeNextMap` comparan `seed` **y** `mapId`. Battle Royale y Equipos fijan `nextMapId = 'cocora'` al empezar.
- [ ] **Step 4:** Pasan; `test/teamMode.test.js` y `test/botNav.test.js` siguen en verde.

### Task 5: Cliente arma y dibuja el escenario

**Files:**
- Modify: `client/js/world/world.js`, `client/js/main.js`, `client/js/ui/minimap.js`
- Create: `client/js/world/scenarioPieces.js`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: `world.buildFromSeed(seed, mapId)` / `buildFromSeedAsync(seed, mapId, onProgress)`; `world.builtMapKey` (reemplaza a la comparación con `builtSeed` en `main.js`); `buildScenarioPieces(group, map)` carga los GLB de `scenarios/<mapId>/` con `loadCocoraGltf` y los instancia por `scenarioPieces`.

- [ ] **Step 1:** Cuando `map.mapId !== 'cocora'`, el mundo salta río/agua, pasto (`groundCover`), vegetación del valle, horizonte del valle y estructuras del valle; dibuja un suelo llano (calle gris y césped corto), las piezas del escenario y un horizonte neutro. El minimapa usa `playBounds` como extensión cuando existen.
- [ ] **Step 2:** Verificación con Playwright (como `tools/fx_shots.mjs`): una partida de Resurgimiento con 0 humanos extra y bots; capturas desde la base A, desde una azotea con la cámara libre del espectador y del minimapa. Esperado: el pueblo, sin río ni montañas, sin errores en consola salvo el favicon.
- [ ] **Step 3:** Rendimiento: `/health?perf` y el contador de FPS en calidad media con 8 bots, comparados con el valle en el mismo equipo; el escenario no debe ir peor.

### Task 6: Reglas puras del modo

**Files:**
- Create: `shared/resurgenceMode.js`
- Test: `test/resurgenceMode.test.js`

**Interfaces:**
- Produces: `DEFAULT_RESURGENCE_CONFIG = { teamSize: 4, durationSec: 600, weapons: 'assault_rifle', fillBots: true, botDifficulty: 'normal', mapId: 'pueblo_atomico' }`; `RESURGENCE_TEAM_SIZES = [2, 3, 4]`; `RESURGENCE_DURATIONS = [300, 600, 900]`; `RESPAWN_DELAY_MS = 5000`; `BOUNDS_WARN_M = 10`; `sanitizeResurgenceConfig(raw, base?)`; `resurgenceWinner(score: {A,B}, deaths: {A,B}): 'A'|'B'|null`; `pickRespawnPoint(points, enemies: {x,z}[], allies: {x,z}[], hasLos?: (p, e) => boolean): {x,z,yaw}`. `weapons` admite los valores de `TEAM_WEAPON_MODES` salvo `'loot'` (siempre hay arma inicial más el machete).

- [ ] **Step 1: Pruebas**
  - `resurgenceMode: saneo` (tamaño 5 → 4 por defecto; duración 123 → 600; `mapId: 'cocora'` → `'pueblo_atomico'`, porque el modo solo se juega en escenarios; `weapons: 'loot'` → `'assault_rifle'`).
  - `resurgenceMode: ganador` (`{A:10,B:8}` → `'A'`; `{A:8,B:8}` con muertes `{A:5,B:7}` → `'A'`; todo igual → `null`).
  - `resurgenceMode: reaparición lejos del enemigo` (con un enemigo en un punto, elige el punto que maximiza la distancia al enemigo más cercano; si `hasLos` ve todos menos uno, elige ese; sin enemigos, el más cercano a un aliado).
- [ ] **Step 2:** Fallan. **Step 3:** Implementar. **Step 4:** Pasan; lint limpio.

### Task 7: El modo en el servidor

**Files:**
- Create: `server/room/resurgence.js` (métodos mezclados en `GameRoom.prototype`, como `teams.js`)
- Modify: `server/gameRoom.js`, `server/room/lobby.js` (`startGame({ resurgence: true })`), `server/room/combat.js` (gancho de muerte), `server/room/teams.js` (`updateTeamMatch` y `serializeTeamMatch` despachan por `kind`), `shared/protocol.js` (`SET_RESURGENCE_CONFIG`), `server/validation.js`
- Test: `test/resurgence.test.js`

**Interfaces:**
- Consumes: Tasks 4 y 6; `assignMissingTeams`, `_spawnOneBot`, `applyTeamLoadout`-equivalente de `teams.js`.
- Produces: `this.teamMatch = { kind: 'resurgence', config, score: {A,B}, deaths: {A,B}, endsAt, ended: false, respawnAt: Map<playerId, ms> }`; métodos `setResurgenceConfig(raw)`, `startResurgence()`, `onResurgenceDeath(victim, attacker)`, `respawnParticipant(p)`, `updateResurgence(now)`, `finishResurgence()`. `serializeTeamMatch()` agrega `{ kind, score, deaths, endsAt, respawnAt: ms del jugador o 0 }`.

- [ ] **Step 1: Pruebas** (reloj falso y sala falsa de `teamMode.test.js`):
  - `resurgence: empieza en el pueblo, en bandos, con arma inicial y sin tormenta ni avión` (`map.mapId`, cada jugador con `team`, arma `assault_rifle` + machete, `room.storm` inactivo, `room.plane === null`, bots hasta 4 por bando).
  - `resurgence: una baja suma a la escuadra del atacante y una muerte a la de la víctima` (matar con `applyDamage` de `combat.js`).
  - `resurgence: muerte propia o por caída no suma baja` (score igual, deaths +1).
  - `resurgence: se reaparece a los 5 s, con vida completa, arma inicial y en un punto del escenario` (a los 4,9 s sigue muerto; a los 5,05 s vivo, dentro de `playBounds`).
  - `resurgence: el botín del muerto queda en el suelo` (hay `loot_spawned` o caja con su arma).
  - `resurgence: un bot que reaparece olvida su objetivo y su ruta` (`ai.targetPoint === null`, ruta vacía). *(Review Focus 2)*
  - `resurgence: al acabar el tiempo termina con el ganador y nadie reaparece después` (muerte 100 ms antes del fin: tras el fin no revive ni suma; `GAME_OVER` con `winnerTeam`). *(Review Focus 3)*
  - `resurgence: sin fuego amigo` (aliado no daña a aliado).
- [ ] **Step 2:** Fallan.
- [ ] **Step 3:** Implementar; en `combat.js`, donde hoy se llama `onTeamDeath`, despachar a `onResurgenceDeath` si `tm.kind === 'resurgence'`; quien muere pasa a espectar a un aliado vivo hasta reaparecer.
- [ ] **Step 4:** Pasan; `test/teamMode.test.js` sigue en verde.

### Task 8: Sala, marcador y pantalla final en el cliente

**Files:**
- Modify: `client/index.html` (botón de modo «RESURGIMIENTO» y su panel), `client/js/ui/mainMenu.js`, `client/js/ui/teamLobby.js` (o `client/js/ui/resurgenceLobby.js` nuevo si `teamLobby.js` crece demasiado), `client/js/ui/teamHud.js`, `client/js/ui/hud.js`, `client/style.css`
- Test: `test/resurgenceUi.test.js` (funciones puras de texto/formato)

**Interfaces:**
- Consumes: `serializeTeamMatch()` con `kind: 'resurgence'` (Task 7), `C2S.SET_RESURGENCE_CONFIG`.
- Produces: `formatResurgenceClock(msLeft): string` (`'9:59'`, `'0:00'`), `resurgenceBanner(score, myTeam): string`.

- [ ] **Step 1: Pruebas** de `formatResurgenceClock` y `resurgenceBanner`.
- [ ] **Step 2:** Botón de modo con etiqueta «Escuadras · reaparición» y texto «Reaparece hasta que acabe el tiempo. Gana la escuadra con más bajas.»; panel con escenario (solo «Pueblo atómico»), tamaño de escuadra, duración, arma inicial, bots y dificultad.
- [ ] **Step 3:** En partida: marcador arriba (bajas A · reloj · bajas B, colores de `TEAMS`), cuenta regresiva «Reapareces en N», aviso «Vuelve al pueblo» a `BOUNDS_WARN_M` del borde.
- [ ] **Step 4:** Pantalla final: escuadra ganadora o «Empate», bajas y muertes por escuadra, mejor jugador.
- [ ] **Step 5:** Verificación con Playwright en escritorio y en viewport de móvil (390 × 844): capturas de la sala, del marcador y de la pantalla final.

### Task 9: Documentación y cierre

**Files:**
- Create: `docs/ESCENARIOS.md` (cómo agregar un escenario: carpeta, `npm run escenarios`, módulo en `shared/map/scenarios/`, registro en `mapRegistry.js`)
- Modify: `CONTEXTO.md` (modo y mapas)

- [ ] **Step 1:** Escribir la guía.
- [ ] **Step 2:** Suite completa por tandas, `npx eslint .`; registrar cualquier falla previa por nombre.
