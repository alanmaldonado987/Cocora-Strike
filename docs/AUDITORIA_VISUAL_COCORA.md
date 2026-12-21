# Auditoría Técnica y Visual: Mapa Valle del Cocora (`640 × 640 m`, `seed = 2026`)

**Fecha:** 17 de diciembre de 2026  
**Mapa auditado:** `cocora` (`640 × 640 m`, `WORLD_HALF = 320 m`, alturas `9 m` a `63 m`, `WATER_LEVEL = 12,4 m`, semilla base `2026`)  
**Objetivo:** Diagnóstico técnico completo del estado actual del renderizado, posicionamiento, texturas PBR y horizonte exterior del Valle del Cocora frente a la referencia visual objetivo (`Gemini_Generated_Image_19e37cdb0ac3cc64.jpeg`), manteniendo estrictos **≥ 30 FPS** (actualmente medidos en **36–56,2 FPS** en WebGL2/D3D11) y preservando al 100 % la huella determinista (`test/mapFingerprint.test.js`), la física autoritativa y el sistema de destrucción.

---

## 0. Invariantes de Gameplay Verificados (NO romper al implementar mejoras)

En la auditoría de ejecución sobre `generateCocoraMap(2026)` se confirmó que los siguientes sistemas están **100 % operativos y alineados entre servidor y cliente**:

- **Huella determinista (`shared/`):** `test/mapFingerprint.test.js` pasa en verde para las 3 semillas de referencia (`7`, `12345`, `202699`). Cualquier mejora puramente visual debe aplicarse en `client/js/world/` (sin alterar el orden de llamadas a `rng()` ni los colisionadores de `shared/map/`).
- **9 casas destructibles con interior transitable** (`shared/map/destructibleHouses.js`, `client/js/world/destructibleHouses.js`):
  - `choza_destructible` (`104.4, 16.32, -9.2` y `-87.6, 16.36, 60.3`)
  - `finca_destructible` (`73.9, 19.08, -46.9` y `31.5, 19.27, -226.0`)
  - `finca_destructible_v2` (`-179.7, 21.32, 163.9` y `74.7, 18.16, 215.4`)
  - `finca_modular_v1` (`199.3, 15.04, 13.2` y `-179.4, 21.59, -125.5`)
  - `finca_modular_v2` (`168.5, 27.76, -171.7`)
  - Todas con `y === terrainY` (`0,00 m` de desfase sobre su plataforma nivelada), **17 puertas** (`90 HP`), **88 contraventanas** (`40 HP`), **44 vidrios** (`HOUSE_GLASS_STYLE`) y fragmentos estructurales (`100 HP` solo explosivos).
- **2 puentes de madera destructibles por tramos** (`shared/map/bridges.js`, `client/js/world/bridges.js`):
  - Puente norte `puente_madera_v1` en `x = -62.2, z = -64` (`deckMidY = 15,20 m`, `4` tramos × `320 HP`).
  - Puente central `puente_madera_v2` en `x = -3.4, z = 56` (`deckMidY = 14,06 m`, `4` tramos × `320 HP`).
- **2 vados transitables:** `z = -128` y `z = 122` (`bedY = 11,68 m`, `0,72 m` bajo `WATER_LEVEL = 12,4 m`).
- **3 cuevas rocosas explorables** (`shared/map/buildings.js#L74-L187`):
  - *Cueva del Cóndor* (`210, 190`, `8,6 × 16,5 × 4,1 m`, `blockedInside = 0`).
  - *Gruta de Morrogacho* (`-98, -218`, `8,6 × 16,0 × 4,1 m`, `blockedInside = 0`).
  - *Túnel del Farallón* (`-224, 52`, `8,4 × 16,0 × 4,1 m`, `blockedInside = 0`).
- **Árbol de Navidad de `100 m` en Salento** (`x = 56, z = 4`, `y = 14,37 m` con montículo de raíces hasta `19,41 m` por `ROOT_MOUND_MAX`, `5 747` cajas transitables/escaleras verificadas en `test/christmasTree.test.js`).
- **Conteos exactos de vegetación y cobertura en `seed = 2026`:**
  - `waxPalms`: **195** | `cloudTrees`: **225** | `jungleTrees + junglePalms`: **160** (`85 + 75`) | `coffeeBushes`: **255** | `guadua`: **60** | `plantains`: **60**
  - `boulders`: **165** | `stoneWalls`: **48** | `fences`: **72** | `barrels`: **52** | `fallenLogs`: **46** (+ `3` `logPiles`)
  - **Monumento COCORA**, aeronaves decorativas (`ah64_wreck`, `uh1h_wreck`, `blackhawk`, helicóptero siniestrado central), **33 animales** y **24 vehículos**.

---

## 1. Fallos Encontrados (con archivo y línea aproximada)

### A. Errores de posicionamiento, geometría y horizonte (`seed = 2026`)

1. **Anillo panorámico exterior tapado en un `83,3 %` por `horizonLandscape` + impostors 2D aserrados**
   - **Archivos:** `client/js/world/horizonLandscape.js` (`#L41-L57` y `#L262-L350`), `client/js/world/cocoraVisuals.js` (`#L92-L240`).
   - **Detalle:** El cilindro `cocoraPanoramaRing` se ubica a `r = 865–900 m` con borde superior en `Y ≈ 291,9 m`, pero la malla poligonal exterior `horizonLandscape` llega hasta `OUTER_R = 1100 m` y eleva sus crestas entre `210 m` y `560 m` (incluyendo el cono `NEVADO` en `x = 960, z = -480, height = 560`). En el muestreo radial de `72` ángulos alrededor del valle, **`horizonLandscape` bloquea visualmente el cilindro panorámico en `60` de `72` direcciones (`83,3 %`)**.
   - **Impostors:** Las `210` tarjetas `cocoraOuter*Impostors` (`22–34 m` de ancho) leen celdas de solo `256 × 256 px` de un atlas `512 × 512` con `alphaTest: 0.5` sobre triángulos `flatShading: true` sin textura, dejando bordes pixelados diente de sierra y un contraste plano contra las laderas poligonales.

2. **Camellones 3D de café (`coffeeFurrows`) flotando y solapados con obstáculos**
   - **Archivos:** `client/js/world/foliage.js` (`#L173-L176`, `#L439-L482`), `shared/map/pois.data.js` (`#L30-L34`).
   - **Detalle:** De las `275` instancias de `coffeeFurrows` (`BoxGeometry` rígido de `5,2 × 0,22 × 0,88 m`) generadas en el cliente:
     - **`141` de `275` (`51,3 %`) no respetan `map.exclusion`**, atravesando rocas, árboles, cercas o taludes de plataformas de casas cercanas.
     - **`59` de `275` (`21,5 %`) quedan flotando `> 0,22 m` en sus extremos** porque se instancian con `rotX = 0, rotZ = 0` sobre terrazas escalonadas (`shared/map/terrain.js#L185-L193`).
   - **Densidad visual:** Cada zona de `COFFEE_TERRACE_ZONES` tiene radio `40–48 m` (`~5 000–7 200 m²`) para apenas `~85` matas de café (`255` en total), haciendo que las matas luzcan dispersas en vez de formar parcelas rectangulares tupidas y cercadas como en la referencia.

3. **Árboles 3D de transición del borde plantados sobre el farallón escarpado**
   - **Archivos:** `client/js/world/foliage.js` (`#L394-L418`), `shared/map/terrain.js` (`#L178-L182`).
   - **Detalle:** En los últimos `54 m` antes de `±320 m`, el terreno sube `+28 m` para cerrar la cuenca. El generador visual de `rimPalms` / `rimTrees` coloca `90` árboles a `7,5–14 m` del límite sin consultar `map.getSlopeAt(rx, rz)` ni `map.exclusion`: **`34` de `90` (`37,8 %`) caen en pendientes fuertes (`slope > 0,75`)**, dejando bases parcialmente en voladizo en la pared del farallón (ninguno cruza `±320 m`: `rimCrossEdge = 0`).

4. **Props largos sin inclinación de terreno (`29` flotando en extremos) y peñascos en talud (`20` con hueco lateral)**
   - **Archivos:** `shared/map/props.js` (`#L253`, `#L288`, `#L364`, `#L386`, `#L741`) y `client/js/world/foliage.js` (`#L274-L282`, `#L502`).
   - **Detalle:** `fences`, `stoneWalls`, `fallenLogs` y `equestrianTrails` solo almacenan `rotY` (`rotX = 0, rotZ = 0`) apoyados en el `terrainY` central. En `seed = 2026`, **`29` elementos tienen extremos separados `> 0,32 m` del suelo**:
     - `13` `fallenLogs` y `12` `fences` (brechas de `0,34 m` a `0,52 m`, ej. `(-114.8, 125.3)` con `0,52 m`, `(-290.4, 98.9)` con `0,51 m`, `(-50.4, 200.2)` con `0,52 m`).
     - `2` `stoneWalls` y `2` `equestrianTrails`.
   - **`20` `boulders`** situados en el labio del cráter (`(9.8, 6.3)`, `(-5.8, 8.3)`, etc.) y faldas empinadas presentan huecos laterales de `0,86–2,46 m` en su cara aguas abajo porque el `yOffset = -0.2` fijo no basta en pendientes pronunciadas.
   - *(Nota: `16` `jungleTrees` y `5` `guadua` tienen `p.y` entre `0,65 m` y `1,15 m` por debajo del `terrainY` central debido a `trunkBaseY` en `shared/map/props.js#L51-L58`, lo cual es intencional para que ningún tronco flote en ladera).*

5. **Ausencia de invasiones o bloqueos críticos en `seed = 2026`**
   - `outOfBounds` en `shared/`: **`0`** elementos fuera de `640 × 640 m`.
   - `inRiver`: **`0`** casas, árboles o props dentro del cauce (únicamente los `2` puentes y `riverCobbles`/`riverFoam` previstos).
   - `onTrails`: **`0`** obstáculos bloqueando ejes de senderos.
   - `nearBridges` / `nearCaveMouths`: **`0`** elementos tapando accesos de los `2` puentes o bocas de las `3` cuevas.

---

### B. Fallos de shaders y materiales que anularon mejoras visuales

6. **`terrainPbr.js` sobrescribe el `90 %` del color por vértice de senderos, roca musgosa y cafetales**
   - **Archivos:** `client/js/world/terrainPbr.js` (`#L270-L277`) y `client/js/world/terrain.js` (`#L192-L202`).
   - **Detalle:** En escritorio `terrainPbrReady()` devuelve `true` (están cargados `terrain_albedo.bc.gz`, `terrain_normal.bc.gz`, `terrain_orm.bc.gz`), por lo que la rama de respaldo `else if` en `terrain.js#L196` **nunca se ejecuta**. A continuación, en `terrainPbr.js#L271`:
     ```glsl
     if (pbrW > 0.002) diffuseColor.rgb = mix(diffuseColor.rgb, pbrCol / pbrW * 1.08, clamp(pbrW, 0.0, 1.0) * 0.9);
     ```
     Ese `mix(..., 0.9)` **pisa el `90 %` del color por vértice (`diffuseColor.rgb`)** en todas las capas no-pasto (`trail`, `rock`, `soil`, `sand`, `riverbed`). Como resultado, la tierra rojiza húmeda de los senderos, el verde musgoso de los `3` cerros y los surcos pintados por vértice en los cafetales quedaron prácticamente anulados por los albedos grises/pardos genéricos del arreglo comprimido.

7. **Espuma alrededor de rocas del río formada por octágonos rígidos blancos (`P.riverFoam`)**
   - **Archivos:** `client/js/world/foliage.js` (`#L110-L125`, `#L504`) y `client/js/world/water.js` (`#L93-L120`).
   - **Detalle:** `riverFoamParts` fusiona `8` cilindros planos (`CylinderGeometry(0.28, 0.32, 0.05, 7)`) sin textura alfa, dibujando anillos poligonales blancos duros alrededor de rocas muy oscuras (`riverCobbles`), en lugar de espuma orgánica difuminada con la corriente.

---

## 2. Tabla Comparativa: Referencia (`Gemini_Generated_Image...jpeg`) vs. Estado Actual

| Categoría | Imagen de Referencia | Estado Actual en Motor (`seed = 2026`) | Causa Raíz Identificada |
|---|---|---|---|
| **Paleta y textura del terreno** | Pasto andino luminoso con transición esmeralda/oliva cálida; **red de caminos rojizos/terracota muy definida**; escarpes de roca gris clara estratificada en cerros y borde del valle. | Pasto con buena variación, pero **senderos pardo-grisáceos apagados** y roca de cerros/bordes poco estratificada y sin el matiz musgoso previsto. | `terrainPbr.js#L271` reemplaza al `90 %` los colores por vértice de `trail`, `rock` y `soil`; malla de terreno a paso `2 m` suaviza cortes de farallón. |
| **Río y agua (`Y = 12,4 m`)** | Agua **azul-turquesa vibrante y cristalina**, orillas claras de arena/grava, y **espuma blanca orgánica** cruzando rápidos y vados de orilla a orilla. | Turquesa moderado algo lavado por la niebla; orillas oscurecidas hacia gris (`#6a7372`); **donas octogonales blancas** alrededor de cantos casi negros. | `P.riverFoam` usa `8` cilindros sólidos; `wetFactor` en `terrain.js#L164` oscurece la ribera; falta textura alfa espumosa en rápidos/rocas. |
| **Rocas y cerros (Morrogacho, Cóndor, Farallón)** | Domos y farallones rocosos esculpidos en gris claro cálido con grietas marcadas y musgo verde en crestas; bocas de cueva naturales integradas en el peñasco. | Los `3` cerros son lomas suaves del heightmap; las **`3` cuevas se ven como montones de dodecaedros con un bloque `BoxGeometry` encima** (`structures.js#L165-L203`). | Carcasa exterior de cuevas construida con primitivas básicas y tintes de `boulders`/`darkStoneMat` demasiado oscuros. |
| **Cafetales y vegetación** | **Parcelas rectangulares compactas cercadas** con surcos continuos y densos de café verde oscuro sobre tierra oscura; copas frondosas cálidas, palmas de cera esbeltas y matas de guadua verde vivo junto al agua. | `255` cafetos dispersos en círculos grandes (`r = 40–48 m`); `275` cajas marrones `coffeeFurrows` sueltas (`51 %` solapadas, `21 %` flotando); `cloudTrees` oscuros/facetados. | `coffeeFurrows` usa `BoxGeometry` sin normal de terreno ni exclusión; falta pintar el surco continuo en el shader del suelo y avivar el tinte de copas. |
| **Atmósfera y profundidad (Horizonte exterior)** | Laderas boscosas continuas con palmas subiendo desde el borde del valle y **bancos localizados de niebla blanca** en las faldas, manteniendo nítido y colorido el centro del mapa. | `FogExp2` (`0.00155`) lava el contraste desde vistas altas; en el fondo predominan **colinas poligonales sin textura** que tapan el `83 %` del panorama y tarjetas 2D dentadas. | `horizonLandscape` (`210–560 m`) tapa `cocoraPanoramaRing` (`292 m`), no tiene textura de bosque/roca y `FogExp2` es uniforme en vez de apoyarse en bruma de ladera. |

---

## 3. Diagnóstico de Texturas y Carga de Elementos (Presupuesto Estricto 30 FPS)

### A. Texturas procedurales (`CanvasTexture`, `bumpMap`, `roughnessMap`) a optimizar
1. **Atlas de impostors exteriores (`getCocoraForestImpostorTexture`, `cocoraVisuals.js#L186-L240`):** actualmente `512 × 512` (`256 × 256 px` por celda) para tarjetas de hasta `34 m` -> pixelado evidente en bordes recortados. **Mejora (0 impacto en FPS):** subir a `1024 × 512` (`4` variantes más tupidas) y activar `alphaToCoverage: true` en WebGL2 para suavizar bordes con MSAA sin costo de ordenamiento alfa.
2. **Malla exterior `horizonLandscape` (`horizonLandscape.js#L187`):** actualmente usa `MeshLambertMaterial({ vertexColors: true, flatShading: true })` sin ninguna textura, luciendo como plástico facetado frente al terreno PBR interior. **Mejora:** aplicar una `CanvasTexture` `512 × 512` teselable de dosel de bosque andino + estrías de roca en coordenadas de mundo sobre los `12` sectores existentes (`0` draw calls adicionales) y ajustar la altura máxima exterior / altura del cilindro panorámico para que el panorama `2048 × 512` corone limpiamente las cumbres sin quedar oculto.
3. **Mampostería y madera musgosa (`getCocoraMossyStoneWallPbr` / `getCocoraMossyWoodPbr`, `cocoraVisuals.js#L486-L595`):** patrón rectangular demasiado regular tipo ladrillo moderno; conviene mampostería poligonal irregular de piedra andina con liquen/musgo concentrado en bordes superiores y mayor contraste en `bumpRough`.
4. ** Textura del río y espuma (`getCocoraRiverPbr`, `cocoraVisuals.js#L319-L392`):** sustituir trazos rectangulares finos (`fillRect`) por bandas orgánicas sinuosas de espuma blanca de mayor escala que se lean a `80–180 m` de distancia.

### B. Geometrías básicas o costosas a reemplazar por instancias / shader
1. **Camellones 3D `coffeeFurrows` (`275` cajas en `foliage.js#L173-L176`):** **eliminar la geometría 3D** y renderizar los surcos paralelos de tierra labrada + sombra de hilera **directamente en el shader del terreno (`terrainPbr.js` / `terrainSplat.js`)** dentro de las terrazas cafeteras (`0` triángulos, `0` draw calls, adherencia perfecta a cualquier pendiente).
2. **Espuma de rocas `P.riverFoam` (`~32` instancias × `8` cilindros = `~3 580` triángulos en `foliage.js#L110-L125`):** reemplazar el prototipo de `8` cilindros por **un quad cruzado/horizontal de `2–4` triángulos** con `CanvasTexture` radial de espuma blanca animada (`> 95 %` menos triángulos y apariencia natural).
3. **Exterior de las `3` cuevas (`~75` clones de `DodecahedronGeometry` + `3` `BoxGeometry` en `structures.js#L165-L220`):** reemplazar los cubos y dodecaedros básicos de la fachada/techo por peñascos estratificados generados con `rockGeometry` + material PBR gris-musgoso claro (luego fundidos por `mergeStaticStructures` en `0` draw calls extra), **sin tocar** los colliders ni el hueco libre interior (`~16 × 8,6 × 4,1 m`).

---

## 4. Plan de Acción Priorizado (de Mayor a Menor Impacto Visual)

1. **Prioridad 1 — Desbloquear colores reales en `terrainPbr.js` y pintar surcos de cafetal en el shader del suelo (`0` costo GPU):**
   - En `client/js/world/terrainPbr.js#L271`, modular `trail`, `rock` y `soil` con el tinte por vértice de `terrain.js` (igual que `splatGrassTint` en el pasto) para que los **caminos de tierra rojiza**, la **roca gris-musgosa** de los `3` cerros/farallones y los **surcos oscuros de cafetal** se vean con toda su riqueza cromática.
2. **Prioridad 2 — Horizonte exterior continuo, panorama visible al `100 %`, impostors `1024 × 512` con `alphaToCoverage` y bruma de montaña localizada:**
   - Texturizar los `12` sectores de `horizonLandscape.js` con dosel boscoso/roca, elevar/escalar `cocoraPanoramaRing` por encima de las crestas de `horizonLandscape` para que sea visible en los `360°`, mejorar los impostors exteriores y añadir bancos ligeros de niebla baja en las faldas perimetrales reduciendo ligeramente la bruma central para ganar nitidez y color vivo.
3. **Prioridad 3 — Alineación visual a la pendiente (`getTerrainNormalAt`) y limpieza de cafetales y árboles de borde (cero flotación, cero cambios en `shared/`):**
   - Retirar las `275` cajas `coffeeFurrows`, compactar visualmente las hileras de las `255` matas de café respetando `map.exclusion`, filtrar `slope <= 0.58` y `map.exclusion` en los árboles 3D de transición del borde (`rimTrees`), e inclinar visualmente en cliente (`rotX`/`rotZ` suaves según normal del suelo + pequeño hundimiento adaptativo por pendiente) `fences`, `stoneWalls`, `fallenLogs`, `equestrianTrails` y `boulders` en talud.
4. **Prioridad 4 — Río azul-turquesa intenso, riberas claras y espuma orgánica en quads:**
   - Reemplazar los octágonos de `P.riverFoam` por quads con textura radial de espuma blanca, aclarar cantos rodados (`riverCobbles`) y arena húmeda en `terrain.js`, e intensificar el contraste turquesa/espuma en rápidos y en los `2` vados (`z = -128`, `z = 122`).
5. **Prioridad 5 — Esculpir los afloramientos rocosos exteriores de las `3` cuevas y avivar el follaje *chunky*:**
   - Sustituir el `BoxGeometry` superior y los dodecaedros lisos de las `3` cuevas en `structures.js` por roca estratificada gris-clara con musgo superior (manteniendo intacto el volumen interior y sus colliders), refinar la mampostería irregular en `cocoraVisuals.js` y dar mayor calidez/luminosidad a las copas de `cloudTrees` y `guadua`.
