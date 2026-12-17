# Agregar un escenario (modo Resurgimiento)

Los escenarios son mapas pequeños y propios del modo **Resurgimiento** (escuadras que reaparecen hasta que acaba el
tiempo). El battle royale sigue en el valle. Hoy hay dos: **Pueblo atómico** (casas del City Kit Suburban de Kenney, en
el desierto) y **Carguero** (pilas de contenedores destructibles sobre un buque en altamar; sus modelos salen de `npm run contenedores`, no de `npm run escenarios`).
Diseño: `docs/superpowers/specs/2026-12-15-resurgimiento-design.md`.

## Cómo está armado

- Un escenario va en el **mismo marco de 640 × 640 m** que el valle (lo que asume `WORLD_HALF` no cambia): llanura a
  una altura por encima del río (`≥ WATER_LEVEL + 3`), el escenario en el centro y un área jugable cerrada por paredes
  invisibles. Fuera, solo decorado.
- Servidor, bots y cliente piden el mapa por **(semilla, mapId)** (`shared/map/mapRegistry.js`). La semilla solo
  cambia el botín: la distribución del escenario es fija.
- **Suelo, borde y paisaje.** `groundHalf` dice hasta dónde se dibuja el suelo (el resto del marco de 640 m no se
  dibuja); ahí arranca el anillo de montañas de `client/js/world/horizonLandscape.js` (el mismo del valle) con el
  perfil de su `biome` (`'desert'` en el pueblo; sin bioma, el del valle), que también elige cielo, niebla y luz
  (`client/js/world/mapAtmosphere.js`). Sobre `playBounds` el cliente pone una reja de malla metálica
  (`client/js/world/perimeterFence.js`), donde están las paredes invisibles. Para un bioma nuevo: su perfil en
  `horizonLandscape.js` y sus colores en `mapAtmosphere.js`.
- El generador devuelve la **misma forma de objeto** que el valle (`assembleMap` en `shared/mapGen.js` arma las
  consultas de suelo, agua y botín) más `playBounds`, `spawnPoints`, `teamBases` y `scenarioPieces`.

Lo común a todos (rejillas, colisiones de las piezas, paredes y techo del borde, botín, armado del mapa) está en
`shared/map/scenarios/scenarioBase.js`; un escenario nuevo solo pone su distribución. Las piezas pueden llevar `y`
(apilarse, como los contenedores). Un escenario con varios pisos (el barco) deja el terreno por debajo de todos, hace
cada piso con cajas y pone `multiLevel: true` y `drawGround: false`: `getGroundHeightAt(x, z)` da el piso principal (la
cubierta) para reaparecer y el botín, y el cliente dibuja los pisos a su manera (`shipModel.js`). Con un borde que no se
puede saltar, `boundsWarning: false` quita el aviso de «te sales del área».

El **Pueblo atómico** tiene su propio dibujo (`groundStyle: 'pueblo'`, `client/js/world/puebloTown.js`): suelo por zonas, casas del kit
repintadas con texturas hechas en código y objetos de `shared/map/scenarios/puebloProps.js`. Un escenario sin `groundStyle` sigue
saliendo con los colores del kit y el terreno de siempre.

## Pasos

1. **Modelos.** Copia los GLB en `Modelos 3D/Elementos 3D/Escenarios/<id>/` (con su `License.txt` y, si los GLB usan
   texturas externas, su carpeta `Textures/`). Solo modelos con licencia libre (CC0 o CC-BY con crédito); nada copiado
   de otros juegos.
2. **Hornear.** Agrega el escenario a `SCENARIOS` en `tools/bake_scenarios.mjs` (carpeta, escala a metros, archivo
   de datos) y corre:

   ```powershell
   npm run escenarios
   ```

   Escribe `client/assets/models/scenarios/<id>/<id>.glb` (un nodo por modelo) y `shared/map/scenarios/<Id>.data.js`
   (medidas y cajas de colisión medidas de la huella de cada modelo).
3. **Distribución.** Crea `shared/map/scenarios/<id>.js` siguiendo `puebloAtomico.js`: piezas `{ model, x, z, yaw }`
   (giros de 90° para que las cajas sigan alineadas), paredes del borde, puntos de reaparición (a ≥ 6 m del borde y
   libres de colisiones), bases de las dos escuadras y lugares de botín.
4. **Registro.** Agrega el id a `MAP_IDS` y a `GENERATORS` en `shared/map/mapRegistry.js`, a `RESURGENCE_MAP_IDS` en
   `shared/resurgenceMode.js` y su ficha (nombre, rótulo corto del minimapa, descripción e imagen en
   `client/assets/ui/maps/<id>.jpg`) a `RESURGENCE_MAP_INFO` en `client/js/ui/resurgenceText.js`: así sale en el
   selector de mapa de la sala.
5. **Pruebas.** Copia `test/puebloAtomico.test.js` para el escenario nuevo (forma del mapa, sin agua, reapariciones
   libres, el borde no se cruza, fijo salvo el botín).
6. **Créditos.** Una fila en `client/assets/models/CREDITOS.md`.

## Lo que el escenario no tiene

Vehículos, fauna, paquetes aéreos y tormenta: el modo Resurgimiento no los crea. El cliente no dibuja el río, el
paisaje ni la vegetación del valle cuando el mapa no es `cocora`.
