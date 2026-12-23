# Cambios de la rama que aún no están en main

Qué trae de nuevo la rama `feat/texturas-casas-ventanas-puertas-paracaidas` respecto a `main` (`4db17c5`, ya fusionado aquí). Revisado el 15 de diciembre de 2026.

Cómo está armado el proyecto y qué se afecta al tocar cada parte: [CLAUDE.md](CLAUDE.md).

**Estado:** todo lo de este archivo está en la rama en GitHub, que contiene `main` hasta `4db17c5`. Lint y tipos pasan; de las pruebas solo fallan a ratos `botsMalecon` y una de `shield` (ver Pendientes).

La fusión trajo de `main` el combate por zonas del cuerpo, los abatidos en Equipos y el modo Resurgimiento (Pueblo atómico y Carguero). Cómo conviven con lo de esta rama:

- Un solo catálogo de mapas: ids en `shared/maps.js`, generadores en `shared/map/mapRegistry.js`.
- Battle Royale, Equipos y Práctica usan el mapa elegido en la sala; Resurgimiento usa su escenario sin cambiar esa elección (`lobbyChosenMapId`).
- El cuerpo por zonas respeta la cobertura (`coverBodyDrop` en `shared/hitbox.js`).
- El reloj de la zona empieza cuando todos aterrizan, también en el Malecón.

## Aviso de recarga según el cargador (23 de diciembre de 2026)

- **Antes:** el aviso «RECARGA» y el contador en rojo salían con el 10 % del cargador o con las últimas 2 balas. Por eso la recortada, que lleva 2 cartuchos, lo mostraba siempre, incluso llena.
- **Ahora** depende solo del cargador:
  - **Rojo, con el aviso:** cuando queda el 30 % o menos, redondeado hacia abajo. Un cargador de 30 avisa desde 9 balas y la pistola de 7 desde 2. La recortada y el lanzacohetes solo avisan al quedar vacíos.
  - **Ámbar, sin aviso:** desde la mitad.
- **Archivos:** `LOW_AMMO` y `ammoLevel` en `client/js/player/gameFeel.js`, y la prueba en `test/gameFeel.test.js`.

## Modo Carrera de armas (23 de diciembre de 2026)

Modo nuevo en «Elige el modo». Es todos contra todos, en los escenarios de Resurgimiento (Pueblo atómico y Carguero), y se reaparece a los 5 s.

- **Reglas:**
  - Al empezar se baraja una lista con todas las armas menos el Javelin, que es guiado, y la M2 .50, que solo dispara montada en su trípode. Son 16 armas, y el último nivel, el 17, es el machete, que hace de cuchillo.
  - Todos empiezan con la primera arma y el machete. Cada baja cambia el arma por la siguiente al momento, aunque se esté vivo.
  - Gana la primera baja con el machete en el último nivel.
  - Si se acaba el tiempo, gana quien vaya más adelante: primero cuenta el nivel, después las bajas y después menos muertes.
  - No hay botín en el suelo ni cajas de caídos, y no se puede soltar el arma.
  - Una baja con el machete en otro nivel sube un nivel, como cualquier otra.
  - Morir solo, por ejemplo por una caída o por el propio cohete, no cambia el nivel.
- **Opciones del anfitrión:** escenario, jugadores (de 4 a 12, rellenando con bots), tiempo límite (5, 10 o 15 min) y dificultad de los bots.
- **HUD:** no muestra cuántas armas hay ni en cuál va nadie, a pedido. Arriba solo queda el reloj; al empezar sale «CARRERA DE ARMAS · Todos contra todos», y al subir de nivel el arma cambia en la mano sin ningún aviso. La pantalla final muestra quién ganó, si fue con el machete o por tiempo, y los tres primeros con sus bajas.
- **Cómo está hecho:**
  - Usa `teamMatch` con `kind: 'gungame'` y la misma forma que Resurgimiento.
  - Reutiliza su reaparición (`respawnParticipant`, `RESURGENCE_RESPAWN`), `resetForTeamRound` y el daño.
  - Nadie tiene bando (`team: null`), así que `isAlly` siempre es falso. Los bots cazan al rival más cercano (`botTeamGoal`).
  - Las reglas puras están en `shared/gunGameMode.js` y la partida en `server/room/gunGame.js`.
  - Mensajes nuevos: `SET_GUN_GAME_CONFIG`, `GUN_GAME_STATE` y `GUN_GAME_LEVEL`. Este último lleva el inventario nuevo de quien sube.
  - En el cliente:
    - el panel de la sala es `teamLobby.js` en modo `'gungame'`, sin columnas de bandos;
    - el HUD está en `teamHud.js`;
    - los textos, en `client/js/ui/gunGameText.js`;
    - `applyServerLoadout` de `main.js` lo comparten la reaparición y la subida de nivel.
- **Comprobado:**
  - Pruebas en `test/gunGame.test.js` (11).
  - En el navegador, una partida de 6 desde el menú, con estos pasos:
    - subida de nivel con el arma cambiada en la mano;
    - muerte y reaparición con el arma del nivel;
    - bots subiendo de nivel entre ellos;
    - machete en el último nivel;
    - pantalla final «¡GANASTE LA CARRERA!».
  - Sin errores en la consola.

## Rendimiento, modelos y piezas que se mueven al disparar (23 de diciembre de 2026)

- **FPS: de 55 a 60 con muchos soldados a la vista.** Medido con Chrome visible en el campo de pruebas, con 28 soldados y calidad baja:

  | Tercera persona | FPS | CPU por fotograma | Dibujo |
  |---|---|---|---|
  | Commit `7118006` (sin contorno) | 60 | 10,2 ms | 5,3 ms |
  | Con contorno, antes del arreglo | 55-58 | 15,9 ms | 11,3 ms |
  | Con contorno apagado | 60 | 11,6 ms | 6,2 ms |
  | Con contorno, después del arreglo | 60 | 10,5 ms | 5,3 ms |

  - **Causa:** el contorno de los soldados (`avatarOutline.js`) tenía un material por soldado. Con unos 60 contornos a la vista, Three.js cambiaba de material y de uniformes en cada uno: unos 5 ms de CPU por fotograma, sin depender de la calidad gráfica. Por eso bajar los gráficos no ayudaba.
  - **Arreglo:** un solo material por relación (rival o aliado). El número de stencil de cada soldado se pone al dibujarlo (`onBeforeRender`); Three.js aplica `stencilRef` del material en cada dibujo.
  - En una partida del Cocora con 6 bots no había diferencia (60 FPS, 8-9 ms): la caída solo se veía con muchos soldados en pantalla.
- **Pistola de ráfagas sin ópticas** (`shared/sights.js`, `opticMount.js`, `ironSights.js`): la mira que flotaba sobre ella era la réflex del campo de pruebas. Ahora no acepta ninguna, como la otra pistola y la recortada.
- **Recortada con dos cañones a la vista** (`tools/sawed_off_barrels.mjs`, nueva): rehace la parte de arriba de los cañones con dos tubos, bocas huecas y una costilla hundida entre ellos. Desde arriba se ve la hendidura. Conserva las piezas `barrels` y `forend`, así que la apertura de la recarga sigue igual.
- **Francotirador .50 con forma de rifle de cerrojo ártico** (Meshy, borrador B): culata verde con agujero para el pulgar, bípode plegado y telescópica larga. Mide 1,2 m, antes 1,45 m.
  - Importado con `--split "magazine=:0.10,-0.27,-1,0.275,-0.03,1" --split "bolt=:0.295,0.0,-1,0.37,0.12,-0.035"`.
  - Medidas nuevas en `COCORA_MODELS.heavy_sniper`, `IRON_LINES`, `MAG_POINTS`, `SUPPORT_AT` y `PACK_ARMS_VIEW`.
  - Créditos de Meshy restantes: 650.
- **Armas que se veían de plástico** (`tools/weapon_metal_from_color.mjs`, nueva):
  - **Causa:** los modelos de Meshy traen el mapa de metal casi en cero (el fusil de ráfagas, 97 % no metálico) y una rugosidad de 0,33 a 0,49. Con el entorno de la primera persona, toda el arma reflejaba como polímero barnizado. La AK y la M4 traen un 80 % de metal.
  - **Arreglo:** la herramienta rehace la textura de metal y rugosidad a partir del color. Lo oscuro y gris pasa a acero satinado; lo que tiene color (polímero, madera) queda mate.
  - Aplicada a las dos pistolas, los dos fusiles nuevos, la escopeta de tambor y la .50. La recortada se dejó igual, a pedido: ya traía un 59 % de metal.
  - En tercera persona y en el suelo las armas siguen con el material toon, sin cambios.
- **Corredera y cerrojos que se mueven al disparar** (`client/js/player/actionParts.js`, nuevo):
  - Piezas separadas al importar: `slide` en la pistola rápida (`-1,0.64,-1,1,1,1`), `bolt` en la de ráfagas (`-0.118,0.653,-1,0.146,0.79,-0.05`) y `charging_handle` en el fusil de ráfagas (`-0.248,0.191,-1,0.028,0.246,-0.025`). Se mantuvieron los cortes de cargador de antes.
  - La pieza va atrás en 25 ms y vuelve en 45 ms. Con el cargador vacío se queda atrás hasta recargar.
  - En primera persona arranca en `viewmodel.triggerFire`, el mismo punto que el retroceso. En tercera persona arranca en `triggerFireEffect`, solo de cerca, como el retroceso.
  - El cerrojo de la .50 no salta con el disparo: retrocede con la mano en el ciclo de cerrojo (`HAND_CYCLED`).
  - `tpWeaponMerge` no funde esas piezas (`MOVING_PARTS`).
  - El fusil de infantería no se tocó: su manija no es una pieza que se distinga en el modelo.
- **Índice derecho en el gatillo en primera persona** (`PACK_ARMS_VIEW.grip` en `fpArms.js`):
  - Antes el índice quedaba de 2 a 5 cm por debajo del gatillo en casi todas, y en la escopeta de tambor la mano iba detrás de la empuñadura.
  - Se midió en el navegador dónde cae la falange del índice (`R_point3`) en el espacio del arma y se corrió cada puño para dejarla a 1 cm detrás del gatillo medido en la vista lateral de cada modelo.
  - El fusil de infantería no tiene empuñadura de pistola: la mano toma la garganta de la culata y la muñeca se inclina 0,6 rad (`rightTurn`) para bajar el índice al gatillo.
  - En la pistola rápida la izquierda subió con la derecha (`support`) para seguir envolviéndola.
- **Mira de hierro sin ver el arma por dentro** (`applyAds` en `viewmodel.js`):
  - **Causa:** al apuntar, el plano cercano de la cámara del arma avanzaba hasta 3,5 cm antes del alza (tope 20 cm) para esconder la culata. Cortaba lo que hubiera entre el ojo y la mira: la empuñadura de las pistolas y la recortada, el cajón del fusil de infantería bajo el alza. Como las mallas son de una cara, en el corte se veía el arma hueca.
  - **Arreglo:** el plano no pasa de la parte de atrás del arma (`a.rearZ`, 1 cm antes). Las pistolas y la recortada, que quedan enteras delante del ojo, ya no se cortan. En los fusiles la culata pasa bajo el ojo y el plano queda en el mínimo (1 cm): la culata y el cajón se ven enteros, por debajo de la línea de mira.
  - Comprobado con capturas a 120, 250, 450 y 1400 ms de empezar a apuntar en las siete armas nuevas y la M4.
  - Pendiente: en la escopeta de tambor el ojo va por encima del asa y el poste delantero no se ve; el alza del fusil de infantería es un bloque macizo que tapa la mitad de abajo con la mira de hierro.
- **Fusil de infantería: el alza se oculta al montar una óptica.** Era un bloque sobre el riel que tapaba el punto rojo, la réflex y la holográfica. Se separó al importar como pieza `rear_sight` (`--split "magazine=:0.060,-0.220,-1,0.251,-0.038,1" --split "rear_sight=:0.27,0.158,-1,0.41,0.22,1"`, luego `tools/weapon_metal_from_color.mjs`) y va en `hideWithOptic` de `IRON_LINES` (`ironSights.js`), como en la AK, la M4 y la M249. Con la mira de hierro sigue a la vista.
- **Pruebas:** `actionParts` (nueva) y `contornoSoldados` (ahora comprueba que el material es compartido).
- **Comprobado en el navegador** (campo de pruebas):
  - En primera persona, la corredera de la pistola rápida retrocede 7,8 cm y vuelve en unos 30 ms.
  - La pistola de ráfagas hace tres ciclos por ráfaga.
  - La manija del fusil retrocede unos 6 cm.
  - El cerrojo de la .50 retrocede 7,5 cm con la mano.
  - La recortada sigue abriendo a 0,6 rad.
  - No hubo errores de consola.
- **Pendiente:**
  - La sujeción de la mano izquierda no se revisó.
  - En tercera persona el índice sigue cerrado sobre la empuñadura. Con el índice abierto, el dedo salía de lado (+X del arma) y no hacia el gatillo, por cómo se orienta la mano del soldado en el puño; se descartó.
  - La silueta de la .50 en el HUD es la de antes.

## Arsenal: sin morteros, dos principales y armas nuevas (23 de diciembre de 2026)

- **Morteros quitados:** el Mortero 60 mm y el Tatuco ya no existen.
  - Salieron de `WEAPONS`, `HEAVY_WEAPON_IDS`, los grupos, las variantes, el botín y las tablas del cliente (sonido, retroceso, cargado, funda, HUD, práctica y consola).
  - También se quitaron sus proyectiles (`EXPLOSIVES.mortar` y `tatuco`), su espoleta (`ARMING_CONFIG`) y su tabla de elevación (`LOB_ELEVATION`, ahora vacía).
  - Se quitaron la rama de tiro emplazado de `weapons.js` (`updateDeployAim`, `processDeployedFire`, `executeDeployedShot`) y `sanitizeDeployTarget` del servidor.
  - Se borraron `client/js/player/deployAim.js`, `test/mortarDeploy.test.js` y los modelos `weapons/mortar_60mm.glb` y `tatuco.glb`.
  - La M2 sigue emplazándose igual (`deploy: 'tripod'`).
- **Dos armas principales:** las ranuras son 1 machete, 2 secundaria, 3 y 4 principales y 5 bombas.
  - El servidor guarda `p.primaries`: dos ids en orden de recogida, que mantiene `syncPrimaries` en `shared/weaponGroups.js`. Viajan solo al dueño (`PLAYER_PRIVATE_FIELDS` en `snapshotCodec.js`).
  - Una principal que se suelta deja su hueco, y la siguiente que se recoge entra en él.
  - Con las dos llenas, recoger otra a mano cambia la de la mano. Si en la mano va otra cosa, cambia la de la tecla 3 (`weaponHeldInGroup`).
  - En el HUD, `#slot-two-hand-b` es la tecla 4. El HUD, el táctil y la ayuda de teclas usan `primaryInSlot`.
  - Con todo el arsenal (práctica, «Arsenal completo») no hay ranuras fijas: la 3 pasa a la siguiente principal y la 4 a la anterior.
  - La recogida automática del móvil toma una principal mientras quede una ranura libre.
  - El `slot` de la granada pasa de 4 a 5.
- **AK-47:** 24 de daño cada 150 ms (antes 22 cada 135). **AWM:** 68 de daño cada 900 ms (antes 76 cada 1150); sigue tumbando de un tiro a la cabeza.
- **Armas nuevas:** tienen sus estadísticas, balística, retroceso, dispersión, recarga y miras, y ya tienen modelo (ver la sección siguiente). Están en `FIREARM_SLOTS`; `WEAPONS_AWAITING_MODEL` queda vacía.

  | Arma (id) | Ranura | Cómo funciona |
  |---|---|---|
  | Escopeta recortada (`sawed_off`) | Secundaria | 2 cartuchos de 10 perdigones × 10 y mucha dispersión |
  | Pistola de ráfagas (`burst_pistol`) | Secundaria | 3 balas de 17 de daño cada 60 ms y 300 ms entre ráfagas |
  | Pistola rápida (`rapid_pistol`) | Secundaria | 13 de daño cada 240 ms, algo más lenta que la Makarov (210); el clic derecho no apunta, dispara 3 balas en triángulo cada 520 ms |
  | Fusil de ráfagas (`burst_rifle`) | Principal | 4 balas de 17 de daño cada 65 ms y 360 ms entre ráfagas |
  | Fusil de infantería (`battle_rifle`) | Principal | Semiautomático, 40 de daño cada 290 ms |
  | Escopeta automática de tambor (`drum_shotgun`) | Principal | 8 perdigones × 8 cada 250 ms y 12 en el tambor |
  | Francotirador antimaterial .50 (`heavy_sniper`) | Principal | 115 de daño, 1,9 s entre tiros y 3 balas |

  - Las mecánicas están en `shared/fireModes.js`:
    - **Ráfagas:** en el cliente, `stepBurstTrigger`. En el servidor, `shotCadenceOk` y `noteShot`, que reemplazan la comprobación de `lastShotAt` en `executeAuthoritativeShot`.
    - **Triángulo:** `triangleDirs` y `shotRounds`. El cliente manda `alt: true` (`server/validation.js`) y el servidor reparte las tres balas y gasta tres del cargador.
- **Quedó sin usar:** el dibujo del arma emplazada (`deployProps.js`, `deployHands.js` y sus llamadas en `soldierAvatar.js`), el efecto de salida en `explosivesFx.launchBlast` y los perfiles de sonido `mortar`/`tatuco`. No hacen nada sin un arma `deploy: 'mortar'`; quedan para limpiar.
- Pruebas: `armasNuevas` (nueva) y `ranurasArmas` y `autoPickup` (cambiadas). Se ajustaron las que nombraban los morteros.

## Modelos de las armas nuevas (Meshy) y su activación (23 de diciembre de 2026)

- **Modelos:** las siete se hicieron con la API de Meshy (text-to-3d: borrador y refinado con textura PBR).
  - Se importaron con `tools/import_cc0_weapon.mjs --tex 1024 --pbr 512,256 --max-tris 9000` a `client/assets/models/weapons/<id>.glb`. Cada una tiene 9000 triángulos y pesa entre 180 y 340 KB.
  - La primera persona usa su PBR. La tercera persona y el suelo usan el color en toon.
  - Para repetir un modelo, los ids de las tareas de Meshy están en el registro de la sesión; no en el repo. La clave va en `.env` (`MESHY_API_KEY`, ignorado por git).
- **Catálogo y variantes:**
  - `COCORA_MODELS` en `cocoraAssets.js`: `yaw` π/2, porque la boca viene en −X, y `grip`, `hand` y `bore` medidos sobre una vista lateral con rejilla.
  - Una variante por arma en `shared/weaponVariants.js`, que con eso entra en el catálogo de botín.
  - Línea de mira y riel en `IRON_LINES` (`ironSights.js`).
- **Primera persona:** brazos del pack con nuestra arma (`PACK_ARMS_VIEW` en `fpArms.js`, como la M249 y el RPG), con agarre y apoyo medidos. Postura de pistola para las tres secundarias.
  - Recargas en `reloadMotion.js`:
    - La recortada es abatible de verdad (`sampleBreakOpen`): los cañones con el guardamanos (piezas `barrels` y `forend` del GLB) giran 0,6 rad sobre la bisagra (`BREAK_HINGE`), la parte de atrás sube, salen las vainas con la boca arriba, la izquierda trae dos cartuchos de la cartuchera a las recámaras y cierra subiendo el guardamanos. `reloadMotion` devuelve `breakOpen` (0..1) y `breakActionParts`/`updateBreakAction` (`magazinePart.js`) lo aplican en primera y tercera persona. El cartucho en la mano es el de la escopeta.
    - Las demás usan los puntos de su cargador y su manija (`MAG_POINTS`). El bullpup lleva el cargador detrás de la empuñadura, y la .50 tiene cerrojo a la derecha y lo acciona tras cada tiro (`FP_CYCLE`).
  - El resto de tablas por arma también tienen sus entradas: ADS, adelanto, retroceso, distancia del ojo y apoyo (`weaponAnchors.js`), sacudida, retroceso del cuerpo, escala de óptica y apoyo medido en tercera persona.
- **Cargadores de verdad:** las seis armas con cargador lo traen como pieza aparte, el nodo `magazine`.
  - Se separó al importar con `--split "magazine=:x0,y0,z0,x1,y1,z1"`, una caja en el espacio del GLB de Meshy (el nodo de origen no tiene nombre).

    | Arma | Caja |
    |---|---|
    | `burst_pistol` (subfusil compacto) | `0.349,-0.952,-1,0.730,-0.171,1` |
    | `rapid_pistol` (cargador largo) | `0.136,-0.95,-1,0.952,-0.269,1` |
    | `burst_rifle` | `0.241,-0.462,-1,0.622,-0.056,1` |
    | `battle_rifle` | `0.060,-0.220,-1,0.251,-0.038,1` |
    | `drum_shotgun` | `-0.161,-0.315,-1,0.100,0.006,1` |
    | `heavy_sniper` | `0.196,-0.165,-1,0.374,-0.027,1` |

  - Al recargar, el nuevo `client/js/player/magazinePart.js` mueve la pieza en primera persona (`viewmodel.js`) y en tercera (`soldierAvatar.js`):
    - el cargador sale con la mano izquierda, desplazado lo que la mano se aleja del brocal (`reloadMotion` ahora devuelve `well`);
    - el viejo cae por gravedad;
    - el nuevo sube con la mano y entra.
  - Usa las mismas fases que el cargador de utilería, que con ellas ya no se muestra.
  - Las piezas se guardan en un `WeakMap`, no en `userData`, porque `clone` lo copia con JSON.
  - En el navegador se midió la pieza durante la recarga en vacío del fusil de ráfagas: en su sitio hasta el 25 %, baja ~28 cm con la mano, cae y vuelve encajada al 57 %. La .50 hace lo mismo.
  - La recortada no tiene cargador: se separaron sus cañones con `--split "barrels=:-0.166,0.104,-1,0.111,0.357,1" --split "forend=:-1,-0.016,-1,-0.166,0.357,1"`.
  - En tercera persona `mergeHeldWeapon` (`tpWeaponMerge.js`) fundía esas piezas con el resto del arma al compartir material, y no se movían: ahora deja sueltas `magazine`, `barrels` y `forend`, pero solo en las armas de `MOVING_PART_WEAPONS` (`magazinePart.js`). El AK, la M4, el MP5 y la Makarov también traen un nodo `magazine` y siguen fundidos, sin mallas de más en cada soldado. `soldierAvatar.js` solo mueve piezas en esas armas.
- **Ajustes de diciembre (pedido del 23):**
  - Las pistolas cambiaron de modelo: la de ráfagas usa el subfusil compacto con empuñadura delantera y la rápida la de cargador largo. Se intercambiaron los GLB y todas sus medidas (catálogo, `IRON_LINES`, `PACK_ARMS_VIEW`, `MAG_POINTS`, apoyo, ojo, adelanto y silueta del HUD).
  - Las armas a una mano se ven más grandes: pistolas ×1,3 y recortada ×1,2, con todas sus medidas escaladas (`size`, `hand`, `bore`, miras, agarres y puntos de recarga).
  - Mira de hierro de las principales: el ojo va justo sobre lo más alto del lomo (perfil medido en el navegador). Antes el asa del fusil de ráfagas, el alza del de infantería y el cajón de la de tambor tapaban el centro. El fusil de ráfagas tiene el ojo a 0,2 m (antes 0,15).
  - Armas a una mano más cerca en primera persona: en cadera `hip` [-0.02, 0.03, 0.12] (la rápida, 0.05 de alto) en `PACK_ARMS_VIEW`, y al apuntar el ojo a 0,38 m de la mira (`EYE_RELIEF`, antes 0,45–0,5). Las manos no tapan el alza.
  - Cadera en primera persona: el fusil de ráfagas y el de infantería se ven más cerca y más rectos (`hip` y `hipRot` en `PACK_ARMS_VIEW`); antes quedaban pequeños y cruzados hacia el centro. En tercera persona se comparó de lado con el AK y la sostienen igual.
- **Francotirador .50:** se apunta por la máscara de su telescópica de fábrica, con los zooms del Cóndor (8x/16x) y el rótulo «ÓPTICA .50». No se le monta otra óptica.
  - `SCOPED_SNIPERS` en el nuevo `client/js/player/weaponTraits.js` se usa en `weapons.js`, `viewmodel.js`, botín, HUD y táctil.
- **Sonido y efectos:**
  - Disparo y recarga prestados de su arma de referencia (`SHOT_SOUND_OF` y `RELOAD_SOUND_OF` en `weaponTraits.js`, aplicados en `audio.js`). La recortada recarga con las piezas del revólver.
  - Cada arma tiene su vaina, humo, fogonazo y familia de foley. La recortada no expulsa vainas al disparar.
  - Si el GLB no carga, se ve el arma clásica v1 de su clase (`CLASSIC_FALLBACK`).
- **Activación:**
  - Las siete están en `FIREARM_SLOTS` y tienen su `LOOT_TYPES`.
  - El botín suelto reparte el mismo 54 % de armas de fuego entre las 14 (`FIREARM_LOOT_WEIGHTS` en `server/room/loot.js`). Las nuevas le quitan parte a las de su clase.
  - También aparecen en las copias del catálogo, el paquete aéreo (`shared/crate.js`), «solo esta arma» de Equipos, el arsenal de práctica y la silueta del HUD.
- **Pruebas:**
  - Cambiadas: `armasNuevas` (ahora exige que se recojan y salgan en el mapa), `weaponRegistry`, `viewmodelPose`, `armasV1`, `ironSights` y `tpWeaponMerge` (el cargador queda suelto).
  - Suite completa (23 de diciembre, tras los ajustes): 1991 de 1994 pasan; solo fallan las tres de `mapFingerprint`, que ya fallaban.
  - En el navegador (campo de pruebas): las siete se ven en cadera, apuntan y recargan en primera persona, sin errores de consola.
- **Pendiente:**
  - La pistola rápida quedó con poco daño por segundo (13 cada 240 ms): revisar en partidas si hay que subirle el daño.
  - La recortada en tercera persona solo se comprobó midiendo el giro de la bisagra, no a la vista de cerca.

## Juego en primera persona (22 de diciembre de 2026)

- La partida empieza en primera persona y la V (o el comando `camara`) cambia a tercera a pie. `cameraMode` en `client/js/player/controller.js` se calcula: es `'third'` fija en el avión, en caída libre, con paracaídas, en vehículos, sentado en una atracción (`ridingAttraction.seated`) y con un gesto (`emoteId`), lo dice `isForcedThirdView()`. Ahí la V no cambia la vista a pie. En los demás casos devuelve la elegida (`_chosenView`, `'first'` por defecto y al empezar cada partida).
- En el avión la V alterna cabina y vista exterior. Ya no existe `cabin_first` en ese ciclo.
- Siguen igual la mira en tercera del mortero y la M2 por su alza.

## Machete y mezcla de disparos (22 de diciembre de 2026)

- **Machete:** ya no dibuja trazadora al golpear (`onShotFired` en `main.js`); era la línea en el centro de la pantalla. Los brazos de las armas blancas van más cerca de la cámara (`PACK_VIEW`, `fpPackRig.js`): `fists` con `hip` `[0.17, -0.12, 0.18]` y `hipRot` `[0, -0.5, 0]` (la mano a ~0.42 m, antes ~0.60 m, y la hoja casi de canto a la derecha para no tapar el centro). Durante el tajo vuelve a una postura centrada (`PACK_VIEW.fists.attack`, `meleeAttacking()` en `fpPackRig.js`, mezcla `meleeStrikeBlend` en `viewmodel.js`), así el golpe cruza la mira y `fists_combate` con z +0.1. Para que el machete se vea entero en la guardia y en los dos tajos, `FP_MELEE.cafetero.tilt` baja de 0.55 a 0.32 (`fpMelee.js`): la hoja pasa por encima de la mira y la punta no se sale. Revisado con `tools/fp_shots.mjs`.
- **Pistola con silenciador:** agarre táctico, ladeada 0.3 rad a la izquierda y las manos 3 cm más arriba en cadera (`SUPPRESSED_CANT` y `SUPPRESSED_LIFT` en `viewmodel.js`, con `suppressorOn` que guarda `setSuppressor`). Se endereza al apuntar y entra y sale con suavizado.
- **Silenciador (pistola y subfusil):** timbre nuevo y +5 dB. En `tools/sound/weaponSources.mjs`: tomas «Isolated» de 9 mm subidas de tono (1.18–1.28), corte más alto (5.2/4.8 kHz) y estante más suave (−5 dB), mecanismo más fuerte, y `PERSPECTIVE_OFFSET_DB.sup`/`supFar` de −11/−11.5 a −6/−6.5. Se regeneraron solo los `*_sup*` con `node tools/build_weapon_sounds.mjs --only pistol,smg` (los demás archivos y el manifiesto no cambian). Se oyen hasta 90 m (`SUPPRESSED_MAX_HEAR`, antes 70).
- **Sin vainas:** el disparo propio ya no suena con la vaina cayendo (`_sfxOwnShot`, `sfxEngine.js`). El bombeo y el cerrojo siguen. `casingSample` queda en `sfxRegistry.js` sin usarse.
- **Disparos frente a pisadas:** `SHOT_BUS_GAIN` sube de +9 a +10 dB (`shotMix.js`) y las pisadas bajan de 0.38/0.36 a 0.21/0.2 (`SFX_MIX.stepWalk`/`stepSprint`).

## Consola y campo de pruebas (rama `dev-sebasjf`, 21 de diciembre de 2026)

- **Una sola consola** (`client/js/ui/devConsole.js` + `consoleCommands.js`), con `F2` (reasignable) o `º`. Funciona en la sala y en la partida, con ayuda, historial y autocompletado. En Práctica se mantienen los comandos de la consola anterior: `carro tesla`, `moto gixxer subir`, `heli`, `ir levadizo`, `ir <x> <z>`. Las palabras de vehículos y lugares están en `ui/devVehicleWords.js`, y `devConsole.js` las sigue exportando para `devConsole.test.js`.
- **Campo de pruebas:** el anfitrión, a solas, escribe `campo`. Se entra a un mapa plano (semilla reservada `FLAT_TEST_MAP_SEED`, generada con `mapId` `cocora`, con `kind: 'flat'`). Es una torre con un piso por zona: tiro, obstáculos, arena, barrio, estructuras, vitrinas y hangar de vehículos. Se sube por un ascensor con panel y cada piso tiene su consola.
  - Mapa: `shared/map/flatMap.js`
  - Servidor: `server/room/testField.js`
  - Cliente: `client/js/world/testField.js`, `hangarPaint.js`, `showcase.js`, `testEnvironment.js`
  - Pantallas: `client/js/ui/testFieldPanel.js`, `vehiclePreview.js`
  - Wiki: `docs/Cocora-Wiki/04 Jugabilidad/Campo de pruebas.md`
- **Hangar:** las 12 plazas salen de `vehicleBaySpot(i)` (dos filas de 6), que comparten el servidor, la pintura y las pruebas. Si se agrega un vehículo, cabe en una tercera fila (revisar `test/testField.test.js`).
- **Cambios en el menú y los controles:**
  - Se quitaron los botones de Práctica del menú Esc.
  - En el campo no se usa la B.
  - La rueda del ratón ya no cambia de arma con un menú abierto (`core/input.js`).
- **Al fusionar `main`:**
  - El `placeOnGround(p, x, z, yaw)` del campo pasó a llamarse `testFieldPlace`, porque `lobby.js` tiene su propio `placeOnGround(p, spot)`.
  - La tormenta del campo solo corre con `tormenta on`.

## Campo de visión más contenido en tercera persona (22 de diciembre de 2026)

- El ajuste «Campo de visión» se aplica entero a la primera persona (60° a 110°). A la tercera solo le llega el 40 % (`THIRD_FOV_SHARE` en `core/settings.js`, función `thirdPersonFov`): de 70° va de unos 63° a 83°, antes de 52° a 102°. Con el campo alto la cámara del hombro se veía muy lejos.
- Lo usan la cámara (`camera.js`), la sensibilidad al apuntar (`input.js`) y la nota de Ajustes, que dice los grados de cada vista. Prueba `campoVision`.

## Teclas nuevas y modo de apuntar en tercera persona (22 de diciembre de 2026)

- **Marcar (ping) pasa a la T.** Antes iba en la rueda del ratón y en la L, que quedó libre. Pulsar dos veces seguidas sigue marcando enemigo.
- **Cambiar mira pasa a Alt izquierdo.** Antes iba en la T.
- **Se quitó la acción de cubrirse.**
  - Se borraron la tecla (`cover` en `KEY_ACTIONS`), el envío de `PLAYER_INPUT_BUTTONS.COVER` en `input.js` y el aviso «[ALT] CUBRIRSE» del HUD (`#cover-prompt`, `hud.js`).
  - La física de la cobertura (`shared/physics/cover.js`) y el servidor siguen igual, pero ninguna tecla la pide.
- **Clic de la rueda: modo de apuntar en tercera persona** (Ajustes `tpAimMode`, también en Ajustes > General):
  - `sight` (de fábrica): «Por la mira». Al apuntar con un arma de mano se pasa a primera persona, como antes.
  - `zoom`: «Zoom de cámara». Se queda detrás del hombro, la cámara se acerca y el campo de visión se cierra como el del arma, sin los aumentos ni la máscara de la mira.
  - Solo cambia en tercera persona a pie (`camera.js` `toggleTpAimMode`). Al cambiar sale el texto «Apuntado: …» (`main.js` `onTpAimModeChange`).
  - Las armas que apuntan por la mira (`TP_ADS_FIRST_WEAPONS`) pasaron de `controller.js` a `gameFeel.js`, con `tpAimsThroughSight` y `TP_AIM_MODES`. `weapons.js` `getScopeInfo` no pone óptica en tercera persona con zoom.
- Pruebas en `terceraPersona` y `pingsYBotTactics`. En el navegador, en el campo de pruebas, con la M4A1:
  - La rueda mostró el texto y, apuntando, siguió en tercera persona (campo de visión de 70° a 46°).
  - Con la rueda otra vez, el apuntado volvió a la mira en primera persona.
  - La T puso la marca azul y el Alt cambió la mira.

## Accesorios de las armas en el campo de pruebas (22 de diciembre de 2026)

- Las consolas de Recepción y del Polígono de tiro tienen la sección **Accesorios del arma** (`ui/testFieldPanel.js` `renderAttachments`):
  - Se elige el arma. Al abrir, sale la de la mano; la lista trae todas las que se tienen y admiten mira o silenciador.
  - Botones de mira: «Sin mira» y las compatibles con esa arma. La montada se ve resaltada.
  - Silenciador «Puesto / Quitado» en la pistola y el subfusil. Es uno solo para las dos armas, como con la U.
  - Se aplica al momento, sin pasar por la consola, y sirve para un arma que no esté en la mano.
- `player/weapons.js`: `selectSightFor(arma, mira)` (`selectSight` la usa con el arma en mano) y `setSuppressorOn(on)`.
- `main.js` pasa al panel `attachments`, `setSight` y `setSuppressor`, y con `?debug` expone `__cocoro.testFieldPanel`.
- Prueba `accesoriosCampo`. En el navegador, en el Polígono de tiro:
  - Con la pistola en la mano se quitó el silenciador.
  - Con la consola se montó la mira 4x en la Carabina M4A1 sin sacarla.
  - Al sacarla, ya llevaba la 4x.

## Contorno de los soldados y marcas (ping) nuevas (22 de diciembre de 2026)

- **Contorno delgado** de los demás soldados (`client/js/player/avatarOutline.js`):
  - Es un casco invertido: una copia de cada malla con piel del cuerpo que comparte geometría y esqueleto, dibujada por dentro y engordada en el shader. Mide 1,3 px y, pasados unos 40 m, se afina con la distancia (tope de 4,5 cm).
  - Tiene prueba de profundidad: **no se ve a través de las paredes**.
  - **Solo la silueta exterior según la cámara.** El cuerpo de cada soldado escribe en el stencil su número (1 a 255) y su contorno solo se pinta donde no está ese número. Así no salen líneas por dentro, donde el brazo tapa el torso, y el contorno de uno sí se ve sobre otro soldado que está detrás. Para eso el lienzo (`quality.js`, `stencil: true`) y la textura del reescalado (`upscaler.js`, `stencilBuffer: true`) llevan búfer de stencil. Todos los contornos comparten un material por relación y el número de stencil se pone al dibujar cada uno (antes había uno por soldado y costaba unos 5 ms de CPU con muchos a la vista). En el Polígono de tiro, el stencil quita entre el 33 % y el 39 % de los píxeles del contorno (las líneas de adentro) en calidad baja y alta.
  - `network.js` lo crea la primera vez que dibuja a cada jugador remoto (`syncAvatarOutline`) y le pone el color de su relación. Fuera del modo Equipos todos son rivales. Como comparte geometría con el cuerpo, `avatarLod.js` también lo simplifica.
  - En Ajustes: `outlines` (encender o apagar), `outlineEnemyColor` (rojo `#ff3b30`) y `outlineAllyColor` (celeste `#38bdf8`), con selector de color. `settings.js` sanea los colores (`hexColor`).
  - Con WebGPU (experimental) no se dibuja, porque `onBeforeCompile` no corre.
- **Marcas** con la T (antes, la rueda del ratón o la L; `shared/pings.js`, `server/room/pings.js`, `ui/pingMarkers.js`, `main.js` `onPingRequest`):
  - Una pulsación pone una marca **azul** fija donde apunta la mira.
  - Una segunda pulsación en menos de 350 ms (`PING_DOUBLE_MS`) la vuelve **roja** (enemigo) en el mismo punto.
  - Pulsar con la mira sobre la marca propia la quita (mensaje `clear`).
  - Una por jugador (`PING_MAX_PER_PLAYER = 1`): la nueva reemplaza a la anterior. Duran 5 s (`PING_TTL_MS`).
  - Ya **no siguen al enemigo** ni llevan `targetId`. Tampoco hay marcas de objeto ni de vehículo.
  - En pantalla, un ícono pequeño con la distancia en metros y el nombre de quien la puso debajo.
  - La regla de la pulsación es la función pura `pingPressAction`.
  - El rayo de la mira choca con lo que hay encima del mundo: soldados (rivales, compañeros, bots, muñecos), vehículos y objetos del suelo (`ui/pingAim.js` `pickPingHit`, cápsula, caja girada por el rumbo y esfera; cajas de vehículos con `vehicleView.pingBoxes()`). La marca cae en el punto del choque y se queda fija ahí.
  - Toca `shared/` y `server/`: hay que reiniciar el servidor de `npm start`.
- Pruebas: `contornoSoldados` y `pingAim` (nuevas), `pingsYBotTactics` y `text`. En Práctica, la marca apuntando a un muñeco a 11 m cayó a 0,4 m de su centro, a la altura del pecho; el contorno sigue visible después de cambiar el color desde Ajustes. En el navegador se vio el contorno de un bot a 2,5 m y a 12 m, la marca azul, la roja con doble pulsación, el quitado apuntando y la desaparición a los 5 s.

## Tercera persona: cámara pegada al hombro, cambio de hombro y aviso de disparo bloqueado (22 de diciembre de 2026)

Base: `datos-temp/investigacion_game_feel_tps.md`. Constantes y funciones puras en `client/js/player/gameFeel.js` (`TP_CAMERA`, `TP_TURN`, `TP_RECOIL`, `TP_LEAN`, `BODY_FADE`). No se tocó `shared/`; `CAMERA_FEEL_CONFIG` sigue igual y ahora se usa solo fuera de a pie.

- **Cámara pegada al hombro** (`camera.js`, a pie):
  - Ya no usa el resorte de seguimiento: gira y sigue al personaje en el mismo fotograma. Medido en el navegador: 0 cm de desvío girando a 3 rad/s, 1 cm caminando (antes 19 cm) y 0,3 mm corriendo en curva.
  - Sin balanceo al caminar.
  - La sacudida ya no mueve la cámara de sitio: va en el alabeo y en parte del cabeceo, sin orbitar.
  - Se suavizan solo los saltos bruscos de altura (escalones, bordillos), con `stepJumpM`. Las cuestas se siguen pegadas.
  - Apuntar y entrar a un interior cambian la distancia y el hombro con un resorte corto; antes saltaban de golpe.
  - El vehículo, la caída y la muerte siguen con el resorte de antes.
- **Empujón del disparo:** unos 2 cm hacia atrás por la línea de la mira (`addFireShake`). No mueve la mira.
- **Cambio de hombro:**
  - Acción nueva `shoulder`, tecla **B** por defecto, configurable en Ajustes. Lo que estaba en la B se movió: **cambiar de asiento** pasa a la **O** (`KEY_ACTIONS.seat`, `vehicleDriving.vehicleKeyAction`) y **elegir arma en Práctica** a la **P** (`main.js`). Quien ya había cambiado esas teclas en Ajustes conserva las suyas.
  - Ajuste "cámara sobre el hombro izquierdo" (`shoulderLeft`).
  - Botón táctil "Hombro" (`NEED.thirdPerson`) y línea en la ayuda.
  - Al asomarse por una esquina en cobertura, la cámara pasa sola a ese hombro (`coverPeekSide`).
- **Aviso de disparo bloqueado** (`player/tpAim.js`, `weapons.probeAimBlocked`, cada 0,1 s):
  - Si la bala chocaría antes del punto bajo la cruz (una esquina pegada al personaje), la cruz se apaga y aparece una marca roja donde chocaría (`#aim-block`, `hud.js`).
  - El disparo no cambia: `shotOriginKind` es la misma regla que ya usaba `weapons.js`.
- **Cámara más clara:**
  - El rayo de la cámara atraviesa postes y señales (cajas de hasta 0,55 m en planta) y barandas por debajo del hombro, como ya hacía con los troncos.
  - Apuntando queda más cerca (1,85 m; antes 2,15 m).
  - El cuerpo propio se mantiene entero más tiempo al acercarse la cámara y se vuelve transparente entre 1,45 y 0,55 m (`BODY_FADE`).
- **Cuerpo** (`soldierAvatar.js`):
  - **Giro en el sitio:** el tronco gira hasta 63° con los pies quietos. Pasados 55°, los pies se realinean en 0,32 s (`TP_TURN`). Antes patinaban todo el tiempo desde 30°. No hay clip de paso: los pies giran, no caminan.
  - **Retroceso por arma** (`TP_RECOIL`): la muñeca sube más con la pistola y el revólver, y el hombro y la espalda van más atrás con la escopeta, el francotirador y las pesadas.
  - **Inclinación al esprintar** (`TP_LEAN`): hacia dentro de la curva y atrás al frenar. Solo se dibuja.
  - **Tronco hacia la mira:** con las piernas en diagonal ya existía (`footCounterYaw`); no cambió.
- **Pruebas nuevas:** `terceraPersona`, que mueve `updateCamera` con un jugador de prueba: giro de 90°, balanceo, hombro, sacudida, bordillo, cuesta, `muzzleBlocked` contra una caja del mapa, giro en el sitio, retroceso e inclinación. También `touchLogic` (botón del hombro).
- **Pendiente:**
  - Ver el aviso de bloqueo en el navegador contra una esquina real; en la prueba automática no apareció ninguna.
  - Un clip de paso para el giro en el sitio.

## Subfusil nuevo, un tiro por muestra y silenciador solo en pistola y subfusil (22 de diciembre de 2026)

- **Error corregido: cada disparo sonaba como una ráfaga.** Las tomas "Double Tap", "Burst", "Slow Burst" y "Spray" de Snake traen de 2 a 10 tiros, y `extractShots` (con 0,6 s entre golpes) las tomaba enteras. El subfusil sonaba con 3 a 6 tiros por disparo y los fusiles y la M60 hasta con 9. Ahora esas tomas llevan `last: true` (lo pone solo `snake()` en `weaponSources.mjs`) y de cada una se usa el último tiro, el único con la cola libre. `findOnsets` (`tools/sound/dsp.mjs`) tiene un parámetro nuevo, `maxBack`, para separar tiros dentro de una ráfaga.
- **Subfusil (MP5) con sonido propio:** 9 mm en automático ("Spray" y "Burst"), algo más agudo, con más chasquido y menos grave que la pistola, y una cola más corta. La pistola usa el tiro suelto, el doble y la ráfaga lenta, así las dos armas ya no comparten toma.
- **Silenciador solo en la pistola y el subfusil** (`SUPPRESSIBLE_WEAPONS` en `shared/suppressor.js`). El M4A1, el AK-47 y el francotirador ya no lo admiten: no aparece en su panel, no se recoge solo para ellos y sus armas del suelo ya no traen silenciador. Se borraron sus muestras `_sup` y `_sup_far`. **El servidor de `npm start` debe reiniciarse para aplicar la regla.**
- **Disparo con silenciador más real:**
  - parte de la toma "Isolated" de Snake, sin la reverberación del sitio (`supNear`);
  - el corte sube a 2,8-3 kHz y los medios-agudos bajan 9-10 dB (`supShelf`), así se oye el "pff" seco del 9 mm y no un golpe apagado;
  - la corredera y el cerrojo son grabados (`supMech`: "Slide Release" de la pistola y "Bolt Release" del AR, más agudo, para el MP5), en lugar de clics sintéticos;
  - la cola es más baja y corta (`supTailDb`, `supLen`).
  
  En el juego, el clic sintético del mecanismo ya no se refuerza x1,8 con silenciador (`weaponFoley.ownShotLayers`).
- **Pruebas ajustadas:** `silenciador`, `autoPickup` (panel del arma), `shotMix` y `weaponFoley`.
- **Peso:** 15,2 MB de descarga y 37,2 MB al arrancar.

## Disparos y recargas reales de Snake's Authentic Gun Sounds (22 de diciembre de 2026)

- **Fuente nueva y liviana.** Mientras no se puedan bajar los paquetes de armas de Sonniss 2020–2024, se usan los dos paquetes gratuitos "Snake's Authentic Gun Sounds" de F8 Studios (itch.io, uso comercial libre, sin atribución). Pesan unos 25 MB y van fuera del repo, en `~/Downloads/sonidos-snake` (`LIBRARIES.snake` en `tools/sound/weaponSources.mjs`). Licencia y tomas en `client/assets/sounds/CREDITOS.md`.
- **Disparos cercanos y propios** de pistola, subfusil, M4A1, AK-47, escopeta, francotirador, M60 y M2 .50: ahora salen de grabaciones reales del calibre más cercano (9 mm, 5.56, 7.62x39, calibre 20, .308, 7.62x54R). El revólver no cambió, porque no hay toma de revólver.
- **Lejanos sin cambio.** Snake solo grabó de cerca. La receta tiene un campo nuevo, `keep: ['far']`, y `tools/build_weapon_sounds.mjs` deja esas perspectivas tal como están: no borra sus archivos ni su entrada del manifiesto, y no pide las grabaciones de la FFSL, que ya no están en disco. El disparo lejano con silenciador (`_sup_far`) sí se rehace, a partir de las tomas de Snake.
- **Recargas, bombeo, cerrojo, gatillo vacío y revólver** con tomas reales de Snake (`tools/sound/sfxSources.mjs`, ayudante `snk`). Reemplazan los recortes viejos y los clics sintéticos.
- **Peso:** 15,5 MB de descarga y 39,1 MB al arrancar, dentro del límite de `soundBudget`.
- **Escuchas comparativas** (antes y después) generadas en la carpeta temporal del chat; no van al repo.

## Brazos más pequeños, miras a escala y sonidos de Sonniss (22 de diciembre de 2026)

- **Tamaño del arma en pantalla.** Hay un ajuste nuevo, "Tamaño del arma en pantalla", de 70 a 110 % y 85 % por defecto (`viewmodelSize` en `core/settings.js`).
  - El arma ya se dibujaba con su propia cámara: el campo de visión del mundo no la mueve. Lo comprobé con el mundo a 60°, 78° y 110°: la cámara del arma se quedó en 67°.
  - En cadera, esa cámara se abre según el ajuste y el arma baja un poco. Al apuntar vuelve al encuadre de antes, así la mira queda igual.
  - El AK (`rifle`), con su encuadre de 39,4°, se veía el doble de grande que las demás. Lleva un factor propio, `VIEWMODEL_PACK_SIZE`.
  - La lógica está en `viewmodelFov` y `viewmodelShift` de `player/gameFeel.js`, y `viewmodel.heldFov()` la aplica.
- **Miras a escala del arma.** Se agregó `OPTIC_SCALE` por arma (pistola 0,55, revólver 0,58, subfusil y escopeta 0,82, rifles y M60 0,9) y un retoque por mira para la holográfica, la 3x, la 4x y la nocturna (`opticMount.js`).
  - `scaleOpticForWeapon` escala la malla junto con `below`, `rear`, `front` y `piggyY`, así que el asiento y el apuntado se recalculan solos.
  - Se aplica en los tres lugares donde se monta una mira: `viewmodel.js`, `fpPackRig.setSight` y `loot.js`.
- **Sonidos de Sonniss GDC 2019.** Licencia sin atribución obligatoria; el detalle está en `client/assets/sounds/CREDITOS.md`.
  - Nueva biblioteca `sonniss19` en `tools/sound/weaponSources.mjs`. Los originales van fuera del repo, en `~/Downloads/sonidos-sonniss-gdc/2019`. Se bajaron del espejo público por rangos, solo los archivos usados.
  - **Pasos:** tierra y grava reales (`step_sand`). Hay pasos de carrera con roce de equipo para pasto, piedra, madera, arena y metal (`step_<suelo>_run`, `weaponFoley.stepSampleName`). Sin la toma de esa superficie, suena el paso normal.
  - **Caídas:** hay una por material (`body_fall_dirt`, `_stone`, `_wood`, `_metal`, en `weaponFoley.fallSampleName`).
  - **Daño:** la bala que entra en el cuerpo (`hit_body`) suena antes del quejido, con volumen según el daño (`playDamage(damage)`).
  - **Arma blanca:** tajo y golpe en carne nuevos (`melee_swing`, `melee_hit`).
  - **Manos y equipo:** salen de grabaciones reales de bolsos (`heal_cloth`, que también usan la recarga y la curación).
- **Carga y rendimiento.** La prueba nueva `soundBudget` limita la descarga a 21 MB y la memoria al arrancar a 80 MB; hoy son 15,2 MB y 38,4 MB, más 11,6 MB diferidos. Las caídas y los pasos de carrera poco usados se decodifican en tiempo libre (`DEFERRED_SAMPLE`).
- **Pendiente: los paquetes de armas de Sonniss 2020–2024.** Mientras tanto, los disparos cercanos salen de Snake (sección de arriba). Su descarga pide pasar el control de Cloudflare y su espejo responde 504, así que no se descargaron. Si alguien los baja a mano, basta cambiar las tomas en `WEAPON_SOUNDS` y volver a correr `tools/build_weapon_sounds.mjs`.
- **Pruebas ajustadas:**
  - `fpPackOptics`: la sonda ahora tiene en cuenta la escala de la mira.
  - `viewmodelVisible`: el NaN ahora se inyecta en los resortes del retroceso, que reescriben `recoilZ`.
  - `opticMount`, `gameFeel` y `soundBudget`: casos nuevos.

## Sonido de las armas más real y balas amarillas (22 de diciembre de 2026)

Sin muestras nuevas: son capas que se agregan en tiempo real sobre las tomas grabadas. La lógica pura está en `client/js/audio/weaponFoley.js` y se prueba en `test/weaponFoley.test.js`.

- **Balas:** los trazadores pasan del azul claro a amarillo cálido (`#ffd36b`). Si dan a un jugador, son más naranjas e intensos (`#ffb030`). Se cambia en `TRACER_RGB` y `TRACER_HIT_RGB` de `world/effects.js`.
- **Distancia:** el disparo de otro jugador suena con el retraso de la velocidad del sonido (343 m/s). Primero se ve el fogonazo y luego se oye. No aplica a menos de 8 m y el retraso máximo es 1,2 s. La cola del disparo anterior se funde cuando llega el nuevo.
- **Disparo propio:**
  - Suma un golpe grave en el pecho según el tipo de arma.
  - Suma el ciclo del mecanismo, con la ida y la vuelta del cerrojo o la corredera. La escopeta y el francotirador no lo llevan porque ya tienen su bombeo o su cerrojo grabado.
  - Con silenciador, el golpe grave baja y el mecanismo se oye más.
  - Al aire libre, el valle devuelve un eco apagado, como mucho uno cada 0,22 s. En un interior no hay eco: suena la sala larga.
- **Recarga:** se oyen las manos y la ropa entre las piezas.
  - En la recarga táctica, el cargador va al portacargador.
  - En la recarga en vacío, el cargador cae al suelo y suena según lo que se pisa (tierra, piedra, madera, metal o agua).
  - El revólver, la escopeta y las armas de cinta no sueltan cargador.
- **Arma blanca:** cada tajo tiene su propio tono y su propia fuerza. Un golpe en un cuerpo suma un golpe sordo grave.
- **Prueba:** `shotMix`. El disparo propio ahora agrega varias voces, así que la prueba busca la voz de la toma por su arma.

## Sensación en primera persona (22 de diciembre de 2026)

Plan a partir de `datos-temp/investigacion_game_feel_fps.md`, con estilo de punto medio: mucho impacto, pero sin estorbar la puntería. Las piezas puras están en `client/js/player/gameFeel.js`, `triggerBuffer.js` y `audio/ownShotLedger.js`, y se prueban en `test/gameFeel.test.js`.

- **Respuesta:**
  - El disparo propio suena en el fotograma del clic (`main.js` `onShotFx`), no con el eco del servidor, que llegaba un ping tarde. Su eco ya no lo repite (`ownShotLedger`).
  - Gatillo en vacío (`dry_fire`, que estaba sin usar).
  - Las semiautomáticas guardan un clic hecho hasta 120 ms antes de que el arma esté lista.
- **Impacto:**
  - Hitmarker con pop y fundido, y variantes: cabeza, chaleco o escudo (gris azulado), y baja o abatido (rojo y más grande).
  - Sonido de baja y de chaleco roto (sintetizados).
  - Polvo, astillas y chispas según el material, con `impactMaterial`, el mismo que decide el sonido.
  - Hit-stop de 55 ms del arma al acertar un golpe cuerpo a cuerpo.
- **Cámara:**
  - La sacudida es por trauma: suave, se suma y tiene alabeo. Se mantiene `triggerCameraShake`.
  - Sacudida al disparar según el arma (`FIRE_SHAKE`).
  - Al recibir balas, la vista se ladea al lado contrario del tirador. Es solo alabeo: no mueve la puntería.
  - Inclinación al moverse de lado.
  - Pulso en la recarga, en las fases de `MAG_RELOAD_PHASES`.
  - El enclosure también se mide en primera persona.
- **Arma en mano (`viewmodel.js`):**
  - Retroceso con resorte y rebote, con ladeo y corrimiento al azar.
  - Se ladea al moverse de lado.
  - Se queda atrás al subir, caer y aterrizar.
- **Fogonazo:** ilumina el mundo con una luz del pool fijo (`addLightAnchor` con prioridad), no con una `PointLight` propia. Con 0 luces en la calidad no hay luz.
- **HUD:**
  - El contador del cargador se pone ámbar en el 25 % y rojo parpadeante en las últimas balas.
  - Aviso «RECARGA» o «SIN MUNICIÓN» bajo la cruz.
  - Viñeta roja que late con menos del 30 % de vida, con latido sonoro.
  - El destello de daño sube en el acto y se apaga en 0,42 s.
- **Sonido:**
  - Volumen de cada disparo variable en ±1,5 dB. El tono sigue en ±1,8 %, porque el ±4 % de antes sonaba a otra arma.
  - Clic mecánico en las últimas 3 o 4 balas.
  - Sala larga del disparo propio en interiores (`ownShotSends`).
  - Ducking del ambiente con disparos y explosiones cercanas (`duckAmbience`).
  - Pitido y mezcla apagada tras una explosión muy cercana (`playEarRing` y `muffleMix`, un paso-bajo antes del limitador). Al quedar aturdido también se apaga la mezcla.
- **Ajustes:** «Sacudida de cámara» (0–100 %) e «Inclinar la cámara al moverse de lado».
- **Fuera del alcance:**
  - Ragdoll al morir.
  - Demora para disparar después de esprintar (el usuario no la quiso).
  - Buffer de recarga: la R no se bloquea por otras acciones, así que no hacía falta.
  - Desaturación con poca vida: un `backdrop-filter` de pantalla completa costaba demasiado.
- **Prueba E2E (`test/e2e/lanMultiplayer.spec.js`) al día con la sala nueva:**
  - Entra cuando aparece la ficha «TÚ» (antes esperaba `#waiting-panel`, que ya no existe).
  - Pone los bots en el panel de la sala y arranca con JUGAR en Battle Royale. Con la cantidad elegida, el servidor pone esos bots justos.
  - En el stderr ignora solo los avisos «CONGELADO» de la carga: los congelones del juego ya los mide con `MAX_FREEZES`.
- **Falta probar en el juego:** las intensidades (`FIRE_SHAKE`, `SHAKE_CONFIG`, `HIT_PUNCH`, `VIEW_RECOIL`) están calculadas pero no se han jugado.

## Vehículos militares retirados (17 de diciembre de 2026)

Se quitaron los siete vehículos militares hechos con Meshy: Humvee, Humvee con torreta, tanque, camión lanzamisiles, buggy, Little Bird armado y el Black Hawk de decorado, con sus modelos, armas de vehículo, sonidos, botones táctiles, herramientas y pruebas. Quedan el Hummer, la moto, la bicicleta, el helicóptero de transporte y los 8 civiles del Malecón. La huella del Valle del Cocora cambió porque ya no está el Black Hawk.

## El Pibe rehecho y el porro del baile (17 de diciembre de 2026)

- **El Pibe:** el rigging de Meshy había puesto la tibia y el pie derechos dentro del balón del modelo original. Ahora tiene el esqueleto simétrico de El Vago, con las articulaciones medidas en su malla, los pies apoyados y la manga cortada en línea recta. Lo armó `meshy_output/personaje-pibe/v2/` (carpeta local, fuera de git) y `tools/build_meshy_character.mjs --sin-separar`.
- **«Echarse un porro»** (`client/js/player/tpSmoke.js`): el porro va entre los dedos, se prende, la mano lo lleva a los labios en cada calada (`drags` en `shared/emotes.js`), la brasa se aviva y el humo sale de la boca con la mano apartada. La boca se mide en la malla de cada personaje.
- **Prueba de la piel:** `skinStretch.test.js`, `itemClip.test.js` y las herramientas que usan `tools/lib/avatarNode.mjs` medían siempre al soldado base, porque los cuerpos se cargan solo al elegirlos. Ahora cargan los 20.

## Resumen

| Área | Qué cambia para el jugador |
|---|---|
| Mapa nuevo | Gran Malecón del Río (Barranquilla), se elige en la sala junto al Valle del Cocora |
| Valle del Cocora renovado | Anillo panorámico andino 360° e impostors exteriores (0 árboles 3D pesados fuera de `640 × 640 m`), río azul-turquesa cristalino con rápidos, surcos de café y texturas PBR `512×512` manteniendo semilla `2026`, colisiones y 30+ FPS |
| Hora del día y clima | Día (con Sol 3D) o noche (con Luna 3D), y nubes 3D siempre visibles con cielos variables, poco nublados, parciales o nublados |
| Vehículos civiles | 4 carros y 4 motos, con interior en primera persona |
| Movimiento | Saltar barandas, rejas y carros; cubrirse; nado nuevo; animaciones de Meshy |
| Atracciones | Puente levadizo que se maneja, rueda Luna del Río y carrusel |
| Bots | Navegan en el Malecón por los puentes, sin tirarse al río |
| Rendimiento | Cerca del doble de FPS en el Malecón |
| Carga | El mapa se arma al pulsar JUGAR, con pantalla de carga |

## 1. Gran Malecón del Río

- Mapa de unos 1,4 km que une tres sectores: Central, Norte y Sur (`malecon_rio`). Los sectores sueltos también existen como mapas.
- **Zona Sur:** avenida y caños con puentes, zona industrial con bodegas a las que se entra, parque de diversiones, obra y patio de contenedores.
- **Extremo sur realista (Isla La Loma / Ventana de Campeones):** reconstrucción fiel a las fotos satelitales reales con trazados curvos orgánicos (Catmull-Rom) y bocas viales abiertas a cota unificada (`0.30 m`) sin andenes ni líneas circulares que corten las calles: rotonda de la Aleta del Tiburón con 12 pétalos radiales terracota/marfil y cebras peatonales, bifurcación curva desde el Puente Levadizo con isleta triangular de achurado amarillo, plazoleta curva en la boca del caño con 2 pérgolas gris-azuladas en V, 4 jardineras en cruz y mirador curvo, y vía sureste con bahía de parqueadero diagonal en espina de pescado (`45°`), caseta blanca, sendero bicolor y bosque denso de ribera.
- **Skatepark** con bowl hundido de verdad.
- **Río:** agua con olas, corriente, espuma y color según la profundidad. Nadar con la cabeza fuera no quita vida ni aliento. Quien se ahoga reaparece en el paseo.
- **Brazos del río (Zona Sur):** los tres llegan con agua hasta el límite del mapa y se pierden en el monte, con orillas de tierra irregulares. El río se dibuja con una sola lámina de agua; antes faltaba en cuatro zonas.
- **Orilla:** andén y muro de concreto entre la baranda y el agua, en el Central y el Norte. El andén se queda y el muro se puede saltar hacia el río: las dos cosas son a propósito (decidido el 15 de diciembre de 2026), no las cambies.
- **Calles:** asfalto sin pixelado, y empalme entre el Norte y el Sur con líneas y andenes alineados.
- **Borde del mapa:** monte, ciudad de fondo y choques donde se cortan las vías.
- **Árboles con fruta:** la uva de playa se come con E, cura 15 de vida y vuelve a crecer. Los árboles se derriban con disparos, explosiones, machete o cuchillo.
- **Huellas en la arena** del jugador, de los demás y de los bots.

Archivos: `shared/maps.js`, `shared/map/malecon*.js`, `shared/map/skatepark*.js`, `shared/fruitTrees.js`, `client/js/world/malecon*.js`, `riverWater.js`, `asphaltDetail.js`, `calle72Roundabout.js`, `fruitTrees.js`, `remoteFootprints.js`.

## 2. Atracciones

- **Puente levadizo:** se sube y se baja con E desde su caseta. Las plumas avisan 6 s, el tablero sube en 8 s y baja solo a los 30 s.
- **Luna del Río:** con E se abre la puerta y se entra caminando. Adentro se camina y con ESPACIO se sienta o se levanta. Caben dos por cabina y solo se sube o se baja abajo.
- **Carrusel Veneciano:** se sube parándose encima o con E.
- **Colisión en lo que se mueve:** carros chocones, sillas voladoras, barco, cabinas, carrusel y tablero levantado.

Detalle: [docs/ATRACCIONES_MALECON.md](docs/ATRACCIONES_MALECON.md).

## 3. Movimiento y animaciones

- **Barandas:** se saltan con una mano apoyada. **Rejas altas:** se trepan. **Carros** quietos o lentos: se pasa por encima del capó.
- **Cubrirse (Alt izquierdo):** tras un obstáculo bajo o contra una pared. Al apuntar, se asoma. La zona de impacto cambia con la postura.
- **Nado:** brazada, flotar y trepar al salir, en primera y tercera persona.
- **Paquete de animaciones de Meshy** adaptado a los 20 personajes: sprint, salto, nado, saltos de obstáculos, puerta y cobertura.

Archivos nuevos: `shared/physics/cover.js`, y en `client/js/player/`: `coverPose.js`, `tpVault.js`, `tpSwim.js`, `fpSwim.js`, `parkourClips.js`.
Detalle: [docs/ANIMACIONES_NADO.md](docs/ANIMACIONES_NADO.md) (incluye cobertura y saltos) y [docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md](docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md).

## 4. Vehículos civiles

- **Carros:** taxi, Spark GT, Tesla Model 3 y Suzuki Swift. **Motos:** AKT NKD, Bajaj Boxer, Suzuki Gixxer y Suzuki GSX-R.
- Interior visible solo en primera persona. Por fuera se ve la carrocería original.
- Reciben daño, echan humo y explotan como los demás vehículos.

Archivos: `shared/vehicles.js`, `client/js/world/vehicleModels.js`, `vehicleCabins.js`, `vehicles.js`.

## 5. Cámara

- La cámara en tercera persona no atraviesa paredes, árboles ni vehículos, y el follaje que tapa al personaje se desvanece.
- Cambio suave entre primera y tercera persona.
- En los carros con techo, los ojos quedan por debajo del techo.

Archivos: `client/js/player/camera.js`, `client/js/world/foliageFade.js`, `client/js/player/vehicleDriving.js`.
- Desde el avión, la caída, los helicópteros y las azoteas ya no parpadean el agua, las vías ni los pisos lejanos: el plano cercano de la cámara se aleja con la altura. Las olas se alisan a lo lejos.

Prueba: `test/nearPlane.test.js`. Archivos: `client/js/core/nearPlane.js`, `client/js/world/riverWater.js`, `client/js/world/treeLod.js`.

## 6. Bots

- La malla de navegación depende del mapa y de la semilla; antes el Malecón usaba la del Cocora.
- Cruzan por los puentes, evitan el río y salen trepando si caen.

Archivos: `server/nav/*`, `server/room/bots.js`.

## 7. Cada mapa con sus propias reglas

El botín, la tormenta, las bases de Equipos, la ruta del avión, el minimapa, la luz y el nivel del agua usan las medidas del mapa que se juega. Al empezar otra partida se borra el estado de la anterior.

Prueba: `test/mapasSeparados.test.js`.

## 8. Carga y rendimiento

- El mapa se arma al pulsar JUGAR. La partida espera hasta 60 s a quien todavía carga (`server/room/mapLoad.js`, `client/js/ui/mapLoading.js`).
- En el Malecón solo se dibujan las copias que ve la cámara (`client/js/world/maleconCulling.js`). Medido en una Intel UHD 620: de 6,5–10 FPS a 12,8–21.

## 9. Herramientas de práctica

Consola con `º` o `F2`, solo en Práctica: `carro tesla`, `moto gsxr`, `helicoptero`, `ir levadizo`, `ir <cx> <cz>`.

## 10. Pueblo atómico y Carguero en el selector de la sala

- Se eligen en "Mapa y clima" para Battle Royale, Equipos y Práctica, y quedan también como escenario de Resurgimiento.
- Tienen techo y paredes invisibles: se empieza en tierra, sin avión, vehículos ni paquetes aéreos, con una zona de su tamaño (`scenarioStorm`).
- Corregido: en el Pueblo, la mayoría de los regalos caía fuera de las paredes (venía de `main`).
- Corregido: al empezar en tierra la cámara miraba al lado contrario, también en Equipos y Resurgimiento.
- Corregido: Equipos no mandaba si era de día o de noche.

Prueba: `test/mapasPequenos.test.js`.

## 11. Servidor en modo desarrollo

- `npm run dev` avisa en la consola que se reinicia solo y saca a los jugadores. Para jugar, `npm start`.
- Ya no salen los avisos falsos `sin malla para cocora:undefined`.

Prueba: `test/navAvisosWatch.test.js`. Archivos: `server/index.js`, `server/nav/navService.js`.

## 12. Contenedores nuevos del Carguero

- Contenedores de 9 marcas en pilas de 1, 2 y 3. Algunos están abiertos: se entra y hay un regalo. (La distribución actual, en la sección 15.)
- **Subir:** W + Espacio contra un contenedor lo trepa, de a un piso. Junto a cada pila de 3 hay una de 2, y junto a esta, una de 1.
- **Destruir:** solo con explosiones: un C4 pegado o dos cohetes. Los de arriba caen un piso, con quien vaya encima; quien esté debajo muere. El botín de la pila se acomoda.
- Cada partida y cada ronda empiezan con todos enteros.

Modelos: `npm run contenedores` (`tools/bake_contenedores.mjs`) los arma desde `Modelos 3D/Contenedores/`: de 11.500 a 474 triángulos, con los letreros derechos y sin rendijas.
Archivos: `shared/map/containers.js`, `shared/map/scenarios/carguero.js`, `server/room/containers.js`, `client/js/world/containers.js`, `shared/physics/vault.js`. Prueba: `test/contenedores.test.js`.

## 13. Reaparición en Resurgimiento

- Corregido: al morir, los jugadores se quedaban mirando y no volvían, aunque el servidor ya los había revivido (a los bots no les pasaba porque no tienen cliente). Venía así de `main`.
- `respawnOnFoot` (`client/js/player/respawn.js`) deja al jugador vivo y de pie en el punto nuevo. Lo llama `onResurgenceRespawn` en `main.js`, que ahora también corta la repetición de la muerte.
- La pantalla de eliminado dura 1,2 s en este modo; el resto de los 5 s se ve la repetición con la cuenta "Reapareces en…".
- Si la reaparición llega durante un corte de red, se aplica al reconectar (`onResumed`).
- Prueba: `resurgenceUi`.

## 14. Sol, Luna y nubes 3D con nubosidad variable

- **Sol 3D (`sol_pintura_3d.glb`)** visible en todos los mapas durante el **Modo Día**, quieto (por ahora sin el giro de sus rayos).
- **Luna 3D (`luna_pintura_3d.glb`)** visible en todos los mapas durante el **Modo Noche**, quieta (por ahora sin el pulso de sus estrellas) y con sombras lunares alineadas.
- **Nubes de niebla 3D (`nube_niebla_3d.glb`)** visibles **tanto de día como de noche** en todos los mapas mediante 3 `InstancedMesh` concéntricos (3 llamadas de dibujo en total), sombreadas de blanco/gris de día y plateado azulado a la luz de la luna.
- **Nubosidad variable («Mapa y Clima» en el lobby):** selector sincronizado en red (`Nubes variables`, `Poco nublado`, `Parcialmente nublado`, `Nublado`). En modo variable (`auto`) cambia determinísticamente por semilla de partida; en días nublados aumentan las nubes y la bruma y se atenúa el sol.

Modelos: `npm run ambiente` (`tools/bake_ambiente.mjs`) hornea los 3 `.glb` desde `Modelos 3D/Ambiente/` a `client/assets/models/environment/` (de 21,6 MB a 1,06 MB con WebP + `meshopt`, reduciendo la nube de 29.172 a 932 triángulos).
Archivos: `shared/maps.js`, `client/js/world/skyBodies.js`, `client/js/world/cocoraAssets.js`, `client/js/world/world.js`, `client/js/world/maleconLoader.js`, `client/js/world/maleconSouthEnv.js`, `client/js/world/lights.js`, `client/js/world/sky.js`, `client/index.html`, `client/js/ui/elements.js`, `client/js/ui/lobby.js`, `client/js/main.js`, `server/gameRoom.js`, `server/room/lobby.js`, `server/room/teams.js`, `server/validation.js`, `server/index.js`. Prueba: `test/ambienteCielo.test.js`.

## 15. Barco nuevo en el Carguero

- **Barco:** modelo nuevo, con torre de cuatro pisos y dos pisos bajo cubierta (cocina, baños, camarotes y sala de máquinas) que se recorren por dentro. Reemplaza al casco y la torre hechos en código. La cubierta sigue a 8,6 m del mar.
- **Choques:** salen de las cajas del propio modelo (unas 2.260), no de un bloque por torre o casco. Las escaleras se suben peldaño a peldaño.
- **Puertas:** 37, con su bisagra. Se abren con E o corriendo contra ellas (patada; solo en las del barco). Los 43 vidrios se rompen.
- **Contenedores:** 174 en 82 pilas (22 de uno, 28 de dos y 32 de tres), a lo largo y de través, en ocho bloques con pasillos. Doce abiertos. Las reglas de subir y destruir son las de la sección 12; una explosión bajo cubierta no los alcanza.
- **Marcha:** el barco no se mueve. Corren el mar y la espuma hacia popa, el horizonte se mece ±0,12°, el radar gira y la chimenea echa humo. Se inclina el mar, no la cámara, para no mover la puntería.
- **Suelo:** hay pisos bajo la cubierta, así que el terreno queda debajo de todos (`map.multiLevel`). `getGroundHeightAt(x, z)` sin altura da la cubierta; con altura, el terreno.
- **Bots:** su malla usa celdas de 20 cm y las escaleras como rampas (`map.navAgent`, `map.navRamps`). Suben y bajan por todos los pisos.
- **Rendimiento** (Intel UHD 620, 1280 × 720, calidad baja): mismo tiempo por fotograma que con el barco viejo y 93 contenedores, 30 FPS.

Modelo: `npm run barco` (`tools/bake_barco.mjs`) lo lee de `Mapas/Barco carguero _v1/cargo_ship_hull.glb` (4,3 MB) y deja `barco.glb` (0,65 MB).
Archivos: `shared/map/scenarios/ship.js`, `cargueroStacks.js`, `carguero.js`, `client/js/world/shipModel.js`, `seaPlane.js`, `server/nav/navGeometry.js`, `server/room/interactables.js`. Pruebas: `barcoPisos`, `carguero`, `contenedores`.

## 16. Jugadores invisibles y costo del cielo

- **Jugadores invisibles:** al morir se mira desde los ojos de otro jugador y su cuerpo se esconde (capa de dibujo 5). Al reaparecer en Resurgimiento o empezar otra ronda de Equipos, `resetSpectator` olvidaba a ese jugador sin devolverle el cuerpo, y quedaba invisible en ese navegador. Ahora llama antes a `releaseSpectatorPov`. Comprobado en Pueblo atómico con 7 muertes propias y 30 en total: ningún invisible.
- **Cielo (sección 14):** costaba de 1,7 a 3,6 ms por fotograma en todos los mapas (Intel UHD 620, 1280 × 720, calidad baja). Ahora cuesta de 0,1 a 1,3 ms: luz sencilla (Lambert), el sol y la luna solo se dibujan si están en cámara y, en calidades bajas, hay como mucho 30 nubes y sin la capa exterior.

Archivos: `client/js/player/spectator.js`, `client/js/world/skyBodies.js`. Pruebas: `spectatorFreeCam`, `ambienteCielo`.

## 17. Registro de errores

Lo que falla en el equipo de un jugador queda en el servidor, en `logs/errores-AAAA-MM-DD.log` (no va a git; se borra a los 14 días), y sale una línea en su consola. Cada aviso dice jugador, mapa, arma, si apuntaba, vista, posición, calidad, gráfica y memoria.

- **ERROR:** excepciones, promesas rechazadas y `console.error`, con el archivo y la línea.
- **CONGELADO:** el juego no respondió durante 2,5 s o más con la pestaña a la vista.
- **GRÁFICA:** se perdió el contexto WebGL.
- **CIERRE DE GOLPE:** se avisa cuando ese jugador vuelve a entrar desde el mismo navegador. También sale si se apagó el equipo.
- **SERVIDOR / SERVIDOR CAÍDO:** los errores del propio servidor.

Un error repetido se vuelve a mandar cada 30 s con su cuenta. Tope: 20 avisos por minuto y dirección, y 5 MB por día. `ERROR_LOG_DIR` cambia la carpeta.
Archivos: `client/js/core/errorLog.js`, `server/clientErrors.js`, `server/index.js`, `client/js/main.js` (situación), `client/index.html`. Prueba: `clientErrors`.

**Primer error encontrado con el registro** (17 de diciembre, Carguero, 4 jugadores): la pantalla se congelaba, sin cerrarse, al tener a la vista a otro jugador con el lanzacohetes RPG-7. La copia del cohete que va en la mano se quedaba con una geometría rota y el fotograma se cortaba antes de dibujar. Corregido en `client/js/player/avatarLod.js`. Prueba: `tpWeaponMerge`.

## 18. Pueblo atómico: aspecto nuevo

Referencia: `Mapas/Pueblo Atomico_v1/`. La distribución no cambia: mismas piezas, bases, salidas y los 118 choques de antes; los objetos nuevos se suman.

- **Texturas:** hechas en código, de 512 px, con relieve y rugosidad (`puebloTextures.js`): arena con ondas, asfalto con grietas y doble línea amarilla, concreto, césped, tablas, teja y madera. El tono va en los vértices.
- **Suelo:** lo dibuja `puebloGround.js`, no el terreno del valle (`groundStyle: 'pueblo'`, `drawGround: false`). Tiene aceras de 2 m, bordillos, 10 pasos peatonales, huellas de llantas y polvo. Las aceras cuentan como piso duro para las pisadas.
- **Casas:** mismos modelos del kit, repintados según el color de su paleta, con seis combinaciones pastel.
- **Objetos con choque** (`shared/map/scenarios/puebloProps.js`): 4 mesas de picnic y 2 juegos de cajas en los patios, 6 tendederos, 14 postes que alumbran de noche, 4 hidrantes, 9 buzones, un bus al norte, un sedán al sur y 4 torres por fuera de la reja.
- **Plantas:** árboles y matas del valle en `InstancedMesh`, con las alturas y los choques de los conos que reemplazan, y flores en las 13 materas.
- **Rendimiento** (Intel UHD 620, 1280 × 720, calidad baja, 7 bots): 59,9 FPS; el 99 % de los fotogramas en menos de 21,6 ms. En calidad baja el suelo va sin relieve.

Archivos: `client/js/world/pueblo{Textures,Ground,Models,Town}.js`, `scenarioPieces.js`, `groundCover.js`. Prueba: `puebloAtomico`.

## 19. Animaciones de los personajes (auditoría de animaciones)

Sobre `docs/AUDITORIA_ANIMACIONES_PERSONAJES.md`. Lo ve todo jugador en tercera persona y lo ven los demás.

- **Perfil de esqueleto** (`client/js/player/rigProfile.js`, nuevo): al cargar cualquier personaje se detectan sus huesos (con alias), si tiene dedos, su pose de reposo (T o A) y la altura de la cadera. Un personaje nuevo solo necesita su `.glb` en `characterModels.js`.
- **Cadera:** los clips se anclan al reposo de cada cuerpo. Novia, Montaña, Guerrillero y Maga ya no corren corridos hacia atrás, y no hay tirón al pasar de correr a esprintar (antes 4 cm).
- **Saltar obstáculos y abrir puertas:** el arma va a la espalda y las manos al borde o a la manija. Trepar rejas y contenedores sube las dos manos al borde de arriba.
- **Cuerpo a tierra, plancha, crol y saltos:** la mirada ya no retuerce la columna; solo la cabeza mira arriba y abajo.
- **Abatido:** cuello, columna y manos con los nombres reales de los huesos (antes no se movían).
- **Aterrizaje** tras más de 0,6 s en el aire, **cobertura alta** asomándose a los dos lados (copia en espejo del clip), **empujón** al abrir una puerta corriendo a más de 6 m/s y **retroceso** del arma al disparar.
- **Caída libre y paracaídas:** parten de la misma pose en los 20 cuerpos.
- **Memoria:** 7 clips que el juego no usa ya no se adaptan a cada personaje.

Archivos: `client/js/player/` `rigProfile.js`, `clipRetarget.js`, `parkourClips.js`, `soldierClips.js`, `soldierAnimGraph.js`, `tpCarry.js`, `downedPose.js` y `soldierAvatar.js`. Pruebas: `rigProfile` (nueva), `tpCarry`, `parkourClips`, `soldierClips`.

## 20. Gran Malecón: horizonte en imagen y suelos

- **Horizonte:** el monte y la ciudad de afuera del mapa ya no son miles de árboles y cajas en 3D. Ahora es una banda pintada (monte costero cerca, la ciudad baja con torres detrás y la orilla de enfrente al otro lado del río), con bruma en la base; de noche se oscurece. En la vista del sur bajó de 4,5 a 3,5 millones de triángulos. Los árboles con choque de dentro del límite se quedan.
- **Vía de la Aleta:** la salida de la rotonda hacia la ciudad se dibuja recta desde los 6 m de la rotonda. El servidor la sigue viendo curva (`shared/` no se tocó): la recta no pisa ningún choque, y el pasto ya no crece encima.
- **Suelos:** adoquín beige y terracota (512 px) y asfalto gastado. El agua del río y los caños, algo más verdosa (ya tenía corriente y espuma).
- **Patio de contenedores (Calle 69):** el modelo corrugado del Carguero (CBFU y otras marcas) en lugar de cajas, en los mismos sitios y medidas.

Archivos: `client/js/world/maleconPanorama.js` (nuevo), `maleconBoundary.js`, `maleconLoader.js`, `maleconSouthEnv.js`, `maleconSouthIndustry.js`, `maleconSouthCity.js` y `riverWater.js`. Pruebas: `mapFingerprint`, `maleconMap`.

## Mensajes de red nuevos (`shared/protocol.js`)

- **Cliente → servidor:** `MAP_LOADING`, `MAP_READY`, `PLAYER_INTERACT_ATTRACTION`, `PICK_FRUIT`, `SET_TIME_OF_DAY`, `DEV_SPAWN_VEHICLE`, `DEV_TELEPORT`.
- **Servidor → cliente:** `MALECON_PROP_DESTROYED`, `MALECON_TREE_HIT`, `MALECON_TREE_FELLED`, `ATTRACTION_STATE`, `CONTAINERS_DESTROYED`, `FRUIT_STATE`, `TIME_OF_DAY_CHANGED`.
- **Otros:** botón `COVER` y modos `vault_climb`, `vault_hood` y `vault_window` (`shared/config.js`).

Servidor y clientes deben tener la misma versión.

## Pendientes

Por decidir:

- Autor y permiso de uso del barco (`Mapas/Barco carguero _v1/`): el archivo no lo dice.
- Permiso de uso de los modelos de `Modelos 3D/Contenedores/`: los archivos no lo dicen. Confirmarlo antes de subirlos a GitHub y completar `client/assets/models/CREDITOS.md`.
- Cerca de 2 m del sector Norte que separa la boca del caño y su puente del resto del sector.

Por hacer:

- Confirmar en una partida con lanzacohetes que la pantalla ya no se congela (sección 17): está corregido y con prueba, falta jugarlo.
- Bots que se quedan quietos más de 10 s junto a la avenida y la baranda del río: por eso `botsMalecon` falla cerca de la mitad de las veces (medido en 28 corridas, igual antes y después de cambiar los caños).
- Prueba "escudo levantado" (`shield`, viene de `main`): falla de vez en cuando porque empieza en un punto al azar y, si cae en el agua, el escudo no cambia la velocidad. Darle un punto fijo en tierra. Las de `downed` y `javelin` ya se arreglaron así: siempre el mismo mapa (`DEFAULT_MAP_SEED`) y, la del abatido, un punto llano.
- Empalmar las ciclorrutas del Sur y del Norte (unos 8 m de diferencia).
- Mejorar el modelo de la cabina de la Luna del Río (medidas en `docs/ATRACCIONES_MALECON.md`, sección 2.5).
- Botón táctil para cubrirse, y grabar la cobertura en la repetición de la muerte.
- Conectar dos animaciones que aún no se usan: patada a la puerta (en el Carguero ya se abren corriendo, sin la animación) y asomarse en pared alta.

Por probar en el juego a FPS normales:

- Las animaciones de la sección 19 con varios jugadores: trepar un contenedor, cubrirse contra una pared real y abrir puertas corriendo.
- Saltos, cobertura y asomarse, con otro jugador mirando.
- Dos jugadores en una cabina de la Luna del Río; la rueda en el celular.
- El Carrusel Veneciano.
- Una partida completa en el Carguero y en el Pueblo, y los abatidos de Equipos en el Malecón.

## Qué incluir en el commit

- **Sí:** `client/`, `server/`, `shared/`, `test/`, `tools/`, `CAMBIOS.md`, `CLAUDE.md` y los `.md` de `docs/`. El juego necesita los `.glb` nuevos de `client/assets/` (el mapa pesa unos 21 MB).
- **No:** `Modelos 3D/` y `assets/` de la raíz (fuentes de los modelos), `.agent/`, `.claude/`, las capturas de `docs/` (unos 13 MB) y `dist/`, que ya está ignorada.

Agrega las carpetas por nombre. Con `git add .` entraría también lo de la lista "No".

## Cómo actualizar este archivo

- Al terminar un cambio, corrige la sección que le toca o agrega una. Escribe qué cambia para el jugador y en qué archivos.
- Quita de Pendientes lo que quede resuelto.
- Después de un commit, cambia el commit de referencia de arriba y deja solo lo que siga sin llegar a `main`.
