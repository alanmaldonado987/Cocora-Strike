# Auditoría Técnica: Caminos, Senderos y Piezas Modulares Sueltas en Valle del Cocora (`seed = 2026`)

**Fecha:** 17 de diciembre de 2026  
**Mapa auditado:** `cocora` (`640 × 640 m`, `WORLD_HALF = 320 m`, `WATER_LEVEL = 12,4 m`, semilla `2026`)  
**Documento relacionado:** [AUDITORIA_VISUAL_COCORA.md](AUDITORIA_VISUAL_COCORA.md)  
**Objetivo:** Inventariar todos los modelos `.glb`, geometrías procedurales y arreglos de datos que generan tramos de caminos, senderos y escalones en el Valle del Cocora (`shared/map/` y `client/js/world/`), diagnosticar por qué aparecen como piezas curvas/rectas sueltas o flotando sobre el terreno, identificar qué otros props modulares sufren el mismo patrón y definir la mejor arquitectura para mantener **≥ 30 FPS** sin alterar la huella determinista (`test/mapFingerprint.test.js`).

---

## 1. Inventario Completo de Tipos y Modelos de Caminos / Senderos

En el mapa coexisten **dos sistemas superpuestos**:

### A. Sistema 1 — Red continua pintada en la malla del terreno (`0` triángulos extra)
1. **Segmentos principales (`trailSegments`):**
   - **Archivo:** `shared/map/terrain.js` (`#L116-L138` y `#L201-L206`).
   - **Cantidad:** `21` tramos rectos que unen Salento, las mesetas de las fincas, el campamento maderero, las ruinas, el monumento COCORA, los `2` puentes, los `2` vados y las `3` cuevas.
   - **Cómo funciona:** marca los vértices a `< 3,8 m` del eje con `SURFACE.DIRT_TRAIL` (y `SURFACE.TOWN_COBBLESTONE` en el centro de Salento, `#L197`).
2. **Cruces del Río Quindío (`riverCrossings`):**
   - **Archivo:** `shared/map/terrain.js` (`#L99-L108`) y `shared/map/pois.data.js` (`#L37-L38`).
   - **Componentes:** `2` puentes destructibles de madera (`puente_madera_v1.glb` en `z = -64` y `puente_madera_v2.glb` en `z = 56`) y `2` vados transitables moldeados en el propio lecho (`z = -128` y `z = 122`, cota `11,68 m`).
   - **Activo huérfano detectado:** `client/assets/models/structures/stone_bridge.glb` (`3 082` triángulos, `2 816` vértices, `3` texturas WebP) existe en disco pero **no es referenciado** por ningún módulo de `shared/`, `client/` ni `server/`.
3. **Sombreado del suelo:**
   - **Archivos:** `client/js/world/terrain.js` (`#L123-L159`), `client/js/world/terrainPbr.js` (`#L21-L29`) y `client/js/world/terrainSplat.js` (`#L12-L20`).
   - **Capas:** `splatA.x` (`cobble`, tesela `3,2 m`) y `splatA.y` (`trail`, tesela `4,5 m`).

---

### B. Sistema 2 — Piezas 3D `.glb` sueltas superpuestas sobre el suelo (`Elementos 3D/Caminos`)

Son cargadas por `client/js/world/elementosAssets.js` (`#L16-L25`, `ELEMENTOS_INSTANCED_SPECS`), normalizadas a `Y = 0` por `normalizeElementosSceneToGeometry` (`#L34-L55`) y dibujadas en `client/js/world/foliage.js` (`#L517-L527`).

| Clave en `map.props` | Archivo `.glb` en `client/assets/models/` | Archivo fuente en `Modelos 3D/Elementos 3D/Caminos/` | Variantes geométricas reales | Dimensiones en juego (`X × Y × Z`) | Peso por pieza (Vértices / Triángulos) | Material y modo de renderizado |
|---|---|---|---|---|---|---|
| **`equestrianTrails`** *(pieza curva de la captura)* | `paths/equestrian_trail.glb` | `Meshy_AI_Curved_Equestrian_Trail_Segment_20261104_image-to-3d-texture.glb` | **1 única pieza cerrada:** tramo curvo en gancho/J tipo diorama con **franja de pasto verde esculpida alrededor**. No existen variantes rectas, en L, en T ni cruces. *(Respaldo procedural: `BoxGeometry` + `3` cilindros en `elementosAssets.js#L114-L119`).* | **`4,20 × 0,257 × 3,516 m`** (`size: 4.2`) | **`108 840` vértices / `36 280` triángulos** (`1` textura JPEG) | `InstancedMesh` por celdas de `80 m` (`tier: 'ground'`, `yOffset = -0.02`, `castShadow = false`, `receiveShadow = true`). Material toon propio (`createTexturedStaticMaterial`, `tint: 1.12`); respaldo `rockInstancedMat`. **No comparte material con el terreno.** |
| **`mossyPaths`** | `paths/mossy_path.glb` | `Meshy_AI_Mossy_Garden_Path_20260916_texture_remesh_tri.glb` | **1 única pieza cerrada:** losa corta recta de lajas de jardín con reborde cerrado de musgo en todo el contorno. *(Respaldo procedural en `elementosAssets.js#L122-L127`).* | **`1,657 × 0,225 × 3,20 m`** (`size: 3.2`) | **`56 391` vértices / `18 797` triángulos** (`1` textura JPEG) | `InstancedMesh` (`tier: 'ground'`, `yOffset = -0.015`, `castShadow = false`, `receiveShadow = true`). Material toon propio con su JPEG (`tint: 1.15`). |
| **`stoneSteps`** | `paths/stone_steps.glb` | `Meshy_AI_Stone_Pathway_Steps_20261119_texture.glb` | **1 única pieza:** escalinata corta de piedra que asciende de `-Z` a `+Z`. *(Respaldo procedural de `5` peldaños `BoxGeometry` = `60` tris en `elementosAssets.js#L130-L140`).* | **`2,836 × 1,324 × 3,80 m`** (`size: 3.8`) | **`161 080` vértices / `53 694` triángulos** (`1` textura JPEG) | `InstancedMesh` (`tier: 'shrub'`, `yOffset = 0.0`, `castShadow = propShadows`, `receiveShadow = true`). Material toon propio (`tint: 1.12`). **Sí registra `4` cajas orientadas de colisión** (`tag: 'stone_steps'`, `shared/map/props.js#L792-L800`). |

> **Hallazgo crítico de presupuesto GPU:** Ninguno de esos 3 `.glb` de caminos pasó por decimación low-poly. Entre las `46` instancias colocadas suman **`1 423 911` triángulos potenciales (`1,42 millones`)** en el mapa para decorar parches aislados de menos de `4 m`.

---

## 2. Conteo, Ubicación Actual y Causa de Piezas Sueltas / Flotando (`seed = 2026`)

### A. Diagnóstico detallado de las 3 colecciones de caminos

| Colección | Instancias (`seed = 2026`) | Triángulos totales (`instancias × tris`) | Con bordes flotando (`> 0,18 m`) | Solapadas con `exclusion` | Fuera de `trailSegments` (`> 4,5 m`) | Causa exacta en código (`shared/map/props.js`) |
|---|---:|---:|---:|---:|---:|---|
| **`equestrianTrails`** | **`26`** | **`943 280`** | **`14 / 26`** (`53,8 %`) | **`26 / 26`** | `0 / 26` | En `props.js#L727-L743` avanza a lo largo de cada `trailSegment` con paso **`d += 26` metros** colocando una pieza curva en J de **`4,2 m`**, dejando **`21,8 m` vacíos** entre piezas. Solo usa `rotY = pathYaw` (`rotX = 0, rotZ = 0`), **no lee `getTerrainNormalAt`**, **no consulta `exclusion.canPlace`** y su borde verde de pasto contrasta encima de la tierra rojiza del sendero. |
| **`mossyPaths`** | **`17`** | **`319 549`** | **`12 / 17`** (`70,6 %`) | **`12 / 17`** | **`14 / 17`** (`82,4 %`) | En `props.js#L745-L766` usa `10` coordenadas fijas escritas a mano (`gardenAnchors`, en pares a `0` y `3,3 m`) alrededor de los centros nominales de POIs (`salento.x ± 16`, `fincaOcaso.z + 9.5`, etc.), sin relación con las puertas reales de las `9` casas destructibles, sin `getTerrainNormalAt` y sin `exclusion.canPlace`. |
| **`stoneSteps`** | **`3`** | **`161 082`** | **`3 / 3`** (`100 %`) | **`3 / 3`** | **`3 / 3`** (`100 %`) | En `props.js#L769-L803` prueba `12` ángulos en un círculo fijo (`r = 15,5–17,5 m`) alrededor de `mirador` (`-162.6, -23.3`), `puestoNorte` (`21.6, -193.8`) y `puestoSur` (`61.0, 222.2`), quedando las `3` escalinatas aisladas en mitad de la ladera sin conectar con ningún sendero. |
| **TOTAL** | **`46`** | **`1 423 911`** | **`29 / 46`** | **`41 / 46`** | **`17 / 46`** | **`0` llamadas a `rng()` en `equestrianTrails` y `mossyPaths`; `0` colisionadores en ambos.** |

---

### B. Otros props modulares del mapa con el mismo problema de "piezas sueltas al azar"

1. **`fences` (Cercas rurales de madera con pilares de piedra — `72` instancias en total):**
   - **Ubicación en código:** `shared/map/props.js#L232-L255` (bucle junto a senderos) y `#L350-L365` (relleno aleatorio).
   - **Problema:** El primer bucle alterna de lado izquierdo a derecho cada `14,5 m` y en `seed = 2026` **solo logra ubicar `1` cerca junto a sendero (`fenceNearTrail = 1`)**; las **`71` cercas restantes se dispersan completamente al azar** por todo el valle con rotación fija `0°` o `90°` (`±0,12 rad`), sin encadenar sus extremos para cerrar potreros ni cafetales. Además, **`12` cercas flotan `0,34–0,52 m` en sus extremos** por no inclinarse con la pendiente (`rotX = 0, rotZ = 0`).
2. **`stoneWalls` (Muros bajos de piedra/adobe — `48` instancias):**
   - **Ubicación en código:** `shared/map/props.js#L271-L289`.
   - **Problema:** Se colocan como tramos sueltos de `3,4 m` en radios aleatorios (`14–72 m`) alrededor de los POIs con orientación `0°` o `90°`, nunca conectados en L o en hilera continua (`2` instancias tienen extremos flotando `> 0,32 m`).
3. **`fallenLogs` (Troncos caídos — `46` instancias sueltas + `30` en `3` `logPiles`):**
   - **Ubicación en código:** `shared/map/props.js#L368-L387`.
   - **Problema:** Colocados con `rotX = 0, rotZ = 0` sobre pendientes de hasta `0,48`: **`13` de `46` troncos tienen uno de sus extremos flotando `> 0,32 m`** sobre la ladera.
4. **`coffeeFurrows` (Camellones 3D de cafetal en cliente — `275` instancias):**
   - **Ubicación en código:** `client/js/world/foliage.js#L173-L176` y `#L460-L479`.
   - **Problema:** Cajas rígidas de `5,2 m` generadas sin `rotX`/`rotZ` ni chequeo de `map.exclusion`: **`141` (`51,3 %`) se solapan** con rocas, árboles o bordes de plataformas y **`59` (`21,5 %`) flotan en sus extremos**.

*(Nota sobre los otros props de `elementosAssets.js` para tener en cuenta en el presupuesto: `streetlight_lantern.glb` pesa `13 864` tris × `12` = `166 368` tris, `bench_rustic.glb` pesa `4 096` tris × `12` = `49 152` tris y `colonial_park.glb` pesa `13 504` tris × `1`).*

---

## 3. Opciones Recomendadas y Veredicto para ≥ 30 FPS

### Opción A — Conservar las piezas 3D y encadenarlas en red mediante splines
- **Inconvenientes técnicos bloqueantes:**
  1. **El modelo `.glb` no es teselable:** `equestrian_trail.glb` es un diorama cerrado curvo en forma de J rodeado de pasto verde en sus 4 bordes. Si se encadenan copias cada `~3,5 m` a lo largo de los `~1 450 m` de caminos del mapa (`~415` piezas), los bordes verdes de pasto del propio modelo cortarían transversalmente el camino cada `3,5 m` y las curvas en J formarían ondas artificiales.
  2. **Degradación severa de FPS:** con `36 280` triángulos por pieza, encadenar `~415` tramos introduciría **`~15 millones` de triángulos** adicionales, rompiendo la regla inquebrantable de **30 FPS** estables en gráficas integradas.

### Opción B — Eliminar los tramos 3D sueltos (`equestrianTrails` y `mossyPaths`) y pintar toda la red continua en el shader del terreno (`terrainPbr.js` / `terrainSplat.js`)
- **Ejecución limpia y compatible al 100 % con `mapFingerprint` (`seed = 2026`):**
  1. **Desactivar en cliente `equestrianTrails` (`26`) y `mossyPaths` (`17`):**
     - No instanciarlos en `client/js/world/foliage.js#L525-L526` y retirar `paths/equestrian_trail.glb` y `paths/mossy_path.glb` de la precarga en `client/js/world/elementosAssets.js#L19-L20`.
     - Como ninguno de los dos consume `rng()` ni registra colisionadores en `shared/map/props.js`, **`test/mapFingerprint.test.js` permanece 100 % intacto** sin tocar `shared/`.
  2. **Unificar y enriquecer la red de caminos directamente en el terreno (`0` triángulos extra, `0` draw calls extra):**
     - En `client/js/world/terrain.js`, trazar ramales suaves de conexión (`splatA.y` tierra rojiza húmeda con piedras y `splatA.x` empedrado colonial en accesos) desde la entrada frontal real de cada una de las **`9` casas destructibles** hacia el `trailSegment` más cercano, la plaza de Salento, los `2` puentes y los `2` vados.
     - En `client/js/world/terrainPbr.js#L271`, permitir que el color rojizo cálido por vértice module la textura PBR de `trail` en lugar de ser sobrescrito al `90 %`, logrando caminos continuos, curvos y perfectamente pegados a cualquier pendiente.
  3. **Optimizar `stoneSteps` (`3` instancias con colisión física activa):**
     - Mantener sus `3` posiciones para que coincidan con sus `4` cajas de colisión de `shared/map/props.js#L792-L800`, pero reemplazar en `elementosAssets.js` la carga de `paths/stone_steps.glb` (`53 694` tris/pieza) por el prototipo geométrico limpio de `5` peldaños (`60` tris/pieza) con textura PBR `512 × 512` de piedra musgosa.
  4. **Alinear a la pendiente los demás props alargados (`fences`, `stoneWalls`, `fallenLogs`):**
     - En `client/js/world/foliage.js` (`fillInstances`), calcular la inclinación longitudinal suave desde `map.getTerrainHeightAt` en los dos extremos de cada cerca, muro o tronco caído (más un leve hundimiento adaptativo `-0.08..-0.22 m` según `getSlopeAt`) para eliminar los `29` extremos flotantes sin alterar los colliders del servidor.

### Veredicto Final
**La Opción B es la solución recomendada:**
- **Libera `1 423 731` triángulos (`-1,42 millones` de tris)** y ahorra `3` descargas/texturas `.glb` pesadas al iniciar partida, blindando el margen por encima de **30 FPS**.
- Elimina al 100 % las "islas" curvas de tierra con pasto flotando en mitad de los senderos y garantiza caminos rojizos continuos, orgánicos y adheridos al relieve real del Valle del Cocora.
