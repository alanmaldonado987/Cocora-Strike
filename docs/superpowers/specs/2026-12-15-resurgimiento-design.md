# Modo Resurgimiento y escenarios pequeños (PVP)

**Fecha:** 2026-12-15 · **Estado:** aprobado (casas sólidas en la primera versión)

## Por qué

Partidas cortas y de mucha acción, como el Resurgimiento de CoD: se muere, se reaparece y se sigue peleando hasta que
se acaba el tiempo. Necesitan mapas pequeños y propios (no el valle de 640 m del battle royale) para que haya
combate todo el tiempo, también en el móvil. El battle royale sigue igual en el valle.

## Objetivos

- Un modo nuevo, **Resurgimiento**, que el anfitrión elige en la sala junto a Battle Royale, Equipos y Práctica.
- Un primer escenario, **Pueblo atómico**: un barrio de los años 50 tipo «Doom Town» hecho con el City Kit Suburban
  de Kenney (CC0).
- Una forma de agregar escenarios después (barco carguero, cárcel…) sin volver a tocar el resto del juego.

## Reglas del modo (lo que ve el jugador)

- **Escuadras:** dos escuadras (Amarillo y Azul, los bandos del modo Equipos), de 4 por defecto, rellenas con bots.
  Tamaño elegible: 2, 3, 4 (como los presets de Equipos).
- **Tiempo:** una sola partida de 10 minutos; el anfitrión elige 5, 10 o 15.
- **Al morir:** 5 s viendo a la escuadra (cámara de espectador sobre un aliado vivo) y reaparición en un punto del
  borde del pueblo, lejos de los enemigos. Se reaparece con el arma inicial y sin botín: lo que se llevaba se pierde
  (cae al suelo como en battle royale, para que otros lo recojan).
- **Botín:** en el suelo del pueblo hay armas y objetos para mejorar el equipo.
- **Arma inicial:** la elige el anfitrión entre las opciones de armamento de Equipos (por defecto, un rifle de asalto
  y el machete).
- **Sin tormenta y sin avión:** el pueblo tiene límites fijos. Al acercarse al borde sale un aviso; el borde es una
  pared invisible que no se puede cruzar.
- **Marcador:** arriba, siempre: bajas de cada escuadra y reloj.
- **Fin:** al acabar el tiempo, pantalla final con la escuadra ganadora (más bajas; si empatan, la que tuvo menos
  muertes; si también empatan, empate) y quién hizo más bajas.
- **Sin revivir** (reaparecer ya cumple esa función) y **sin fuego amigo** por defecto.

## No objetivos (esta vez)

- Más de dos escuadras por partida. Se deja preparado (el marcador y la puntuación por escuadra no suponen dos), pero
  el primer modo usa los dos bandos que ya existen.
- Barco carguero, cárcel u otros escenarios: entran después por el mismo mecanismo de escenarios.
- Battle royale en escenarios pequeños, o Resurgimiento en el valle.
- Vehículos, fauna, drones y paquetes aéreos en el escenario.

## Anti-objetivos (sería un fracaso aunque funcione)

- Que el battle royale cambie: mismo valle, mismo rendimiento, mismas pruebas en verde.
- Reaparecer encima o a la vista de un enemigo (muertes al aparecer).
- Que el escenario se vea o se sienta como un trozo del valle (río, montañas, vegetación del Cocora).
- Usar mapas copiados de otros juegos (Nuketown y similares): solo assets con licencia libre.

## Restricciones encontradas en el código

- Hay un solo mapa: `generateCocoraMap(seed)` (shared/mapGen.js) lo arman igual el servidor, el trabajador de
  navegación de los bots (server/nav/navWorker.js) y cada cliente (client/js/world/world.js) a partir de la semilla.
- Unos 20 archivos asumen el mundo de 640 × 640 m (`WORLD_HALF`): terreno del cliente, minimapa, pasto, horizonte,
  granadas, espectador, Javelin, bases de Equipos.
- El río es global: `getWaterProfileAt` (shared/math.js) no depende del mapa, y lo usan física, nado, bots y cliente.
- Las casas de Kenney son cáscaras cerradas a escala de juguete (~1,3 m de ancho, un solo mesh, una textura
  `colormap`, 1 000–2 000 triángulos): puertas y ventanas pintadas, sin interiores.
- El modo Equipos (shared/teamMode.js, server/room/teams.js) ya trae bandos, relleno con bots, opciones de armamento,
  bases y la lógica de bots contra el bando rival; tope de 14 bots en Equipos.

## Enfoques considerados

1. **Escenario dentro del valle** (el pueblo en una esquina, PVP limitado a esa zona). Barato, pero el pueblo
   aparecería en el battle royale: va contra «mapas aparte, como en CoD». Descartado.
2. **Cada escenario con su propio tamaño de mundo.** Lo más limpio a largo plazo, pero hay que cambiar los ~20
   archivos que usan `WORLD_HALF` para que lean el tamaño del mapa, con riesgo para el battle royale. Descartado por
   ahora.
3. **Mismo marco de 640 × 640, otro contenido** — **elegido** (decisión de Claude; Dairo dejó el cómo en sus manos).
   Un escenario es otra distribución del generador: llanura plana, el pueblo en el centro, área jugable de ~160 m con
   paredes invisibles y, fuera, solo decorado sin colisión. Nada de lo que asume 640 m se rompe; solo hay que pasar
   «qué mapa» junto a la semilla.

## Diseño técnico

### Mapas: `mapId`

- Nuevo identificador de mapa: `'cocora'` (el valle, por defecto) y `'pueblo_atomico'`. Viaja junto a la semilla en
  todo lo que hoy lleva `seed`: inicio de partida, entrada a media partida, estado de la sala, `prepareNextMap`
  (server/room/lobby.js), `navWorker` y `client/js/world/world.js`.
- `generateMapSteps(seed, mapId)` en shared/mapGen.js: con `'cocora'` llama exactamente a
  `generateCocoraMapSteps(seed)` (el valle no cambia ni en un bit: la prueba `mapFingerprint` lo vigila); con un
  escenario llama a su generador.
- El generador de escenario devuelve **la misma forma de objeto** que el valle (mismas propiedades y consultas:
  `getTerrainHeightAt`, `getGroundHeightAt`, `colliders`, `buildings`, `lootSpawns`, `isInWater`…), con listas
  vacías donde no aplica (cuevas, puentes, fauna, árbol de Navidad), más:
  - `playBounds: { minX, maxX, minZ, maxZ }` (área jugable),
  - `spawnPoints: [{ x, z, yaw }]` (reapariciones, por el borde del pueblo),
  - `teamBases: { A: { x, z }, B: { x, z } }` (lados opuestos, para el inicio).
- **Terreno:** llano a una altura por encima del nivel del agua (≥ `WATER_LEVEL` + 3 m), así el río global nunca
  aflora: `isInWater` y el nado dan falso aunque `getWaterProfileAt` siga activo. Si alguna consulta del río no pasa
  por la altura del suelo (por ejemplo la malla de agua del cliente), el escenario la apaga por `mapId`.
- **Límites:** paredes invisibles (colisionadores sin dibujo) en `playBounds`, más un aviso en el HUD a 10 m del borde.
- Los consumidores de `WORLD_HALF` no cambian; el minimapa recorta su vista a `playBounds` cuando existen (si no, el
  pueblo se vería como un punto en un minimapa de 640 m).

### Escenario «Pueblo atómico» (`shared/map/scenarios/puebloAtomico.js`)

- Calles en cuadrícula (2 × 3 manzanas aprox.) sobre ~160 × 160 m, con 14–20 casas del City Kit Suburban escaladas
  ×10 (≈ 13 m de ancho, 8–11 m de alto), cercas, árboles, entradas y caminos del mismo kit, y algunos coches o
  barriles del juego como cobertura en la calle.
- Las casas de Kenney son **sólidas** (cobertura, no se entra) y no se destruyen: su colisión es la caja de cada
  casa (o 2–3 cajas en las de forma de L). Decidido por Dairo: primera versión con casas sólidas; casas huecas
  propias con el estilo de Kenney quedan como siguiente paso. Se hornean con un comando nuevo `npm run escenarios` (`tools/bake_scenarios.mjs`) que escala,
  junta materiales y escribe `client/assets/models/scenarios/pueblo_atomico/*.glb` y los datos del escenario.
- Distribución fija (no aleatoria por semilla): el pueblo se juega y se aprende como un mapa diseñado. La semilla
  solo cambia el botín.
- Puntos de reaparición: 12–16 repartidos por el perímetro; bases A y B en lados opuestos.
- Créditos en client/assets/models/CREDITOS.md (Kenney, CC0).

### Modo (`shared/resurgenceMode.js`, `server/room/resurgence.js`)

- `shared/resurgenceMode.js` (puro, con pruebas): configuración por defecto y `sanitizeResurgenceConfig`
  (tamaño de escuadra, duración, armamento inicial, bots, dificultad, mapa), `resurgenceWinner(score, deaths)`
  (más bajas → menos muertes → empate) y `pickRespawnPoint(points, enemies, allies)` (el punto más lejano del
  enemigo vivo más cercano, sin enemigos con línea de visión directa si se puede; desempata cerca de aliados).
- `server/room/resurgence.js` (métodos de la sala, como teams.js): inicio (bandos y bots con las reglas de Equipos,
  mapa del escenario, sin avión ni tormenta), muerte (programa la reaparición a 5 s, suelta el botín, suma baja a la
  escuadra del atacante y muerte a la de la víctima; muerte propia o por caída: no suma baja a nadie), reaparición
  (arma inicial, vida completa, punto de `pickRespawnPoint`), fin por tiempo y pantalla final.
- Bots: reutilizan los objetivos de Equipos (ir hacia el enemigo más cercano) sobre la navegación del escenario.
- Protocolo: estado del modo en el mismo canal que `serializeTeamMatch` (marcador, muertes, fin del reloj,
  reaparición pendiente del jugador).

### Cliente

- Sala: botón de modo **Resurgimiento** (junto a BR, Equipos y Práctica) con su panel: escenario, tamaño de escuadra,
  duración, armamento inicial, bots y dificultad.
- Partida: marcador arriba (bajas por escuadra y reloj), cuenta regresiva de reaparición, aviso de borde.
- Final: escuadra ganadora, bajas y muertes por escuadra, mejor jugador.
- Mundo: `world.js` construye el mapa con `mapId`; el terreno y el pasto del valle no se dibujan en el escenario
  (llanura con textura de calle/pasto corto), y el horizonte del valle se cambia por uno neutro.

## Pruebas

- `mapFingerprint` sigue igual para el valle (la regresión principal).
- Escenario: forma del objeto igual a la del valle; sin agua en el área jugable; reapariciones y bases dentro de
  `playBounds` y fuera de colisionadores; paredes del borde.
- `resurgenceMode`: saneo de la configuración, ganador con desempates, elección de punto de reaparición.
- Sala: una partida simulada con bots (como las de Equipos) en la que hay bajas, reapariciones y fin por tiempo.

## Lo que queda a criterio de quien lo construya

- La disposición exacta de casas y calles, colores del suelo y qué casas del kit se usan.
- Cuántas cajas de colisión lleva cada casa.
- Qué botín y cuánto hay en el pueblo (dentro de las reglas del botín actual).

## Decidido después

- Casas: primera versión con casas sólidas como cobertura (opción a). Después, casas huecas propias con el estilo de
  Kenney (paredes, puertas y un piso).

## Decisiones de Claude para revisar

- Dos escuadras (los bandos de Equipos) en la primera versión.
- Mismo marco de 640 m con otro contenido (enfoque 3).
- Distribución del pueblo fija, no aleatoria por semilla.
- Al morir se pierde lo que se llevaba (cae al suelo), sin revivir, sin fuego amigo.
- Desempate: menos muertes; si sigue igual, empate.
- Paredes invisibles en el borde, en vez de daño fuera de la zona.
