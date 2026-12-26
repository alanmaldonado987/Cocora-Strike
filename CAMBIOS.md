# Cambios de la rama que aún no están en main

Qué trae de nuevo la rama `feat/texturas-casas-ventanas-puertas-paracaidas` respecto a `main` (`4db17c5`, ya fusionado aquí). Revisado el 15 de diciembre de 2026.

Cómo está armado el proyecto y qué se afecta al tocar cada parte: [CLAUDE.md](CLAUDE.md).

**Estado:** todo lo de este archivo está en la rama `dev-dairo`, que contiene `main` hasta `7fb9b04`. Lint y tipos pasan; de las pruebas falla siempre la de triángulos del pibe (`rigRegistry`; ver Pendientes).

La fusión trajo de `main` el combate por zonas del cuerpo, los abatidos en Equipos y el modo Resurgimiento (Pueblo atómico y Carguero). Cómo conviven con lo de esta rama:

- Un solo catálogo de mapas: ids en `shared/maps.js`, generadores en `shared/map/mapRegistry.js`.
- Battle Royale, Equipos y Práctica usan el mapa elegido en la sala; Resurgimiento usa su escenario sin cambiar esa elección (`lobbyChosenMapId`).
- El cuerpo por zonas respeta la cobertura (`coverBodyDrop` en `shared/hitbox.js`).
- El reloj de la zona empieza cuando todos aterrizan, también en el Malecón.

## Unión con `main`: balística nueva y armas nuevas (23 de diciembre de 2026)

`main` trajo balas en vuelo, perforación, tiempo de desenfundar y multiplicadores a la cabeza más altos. Así se unió con lo de la rama:

- **`shared/config.js`:**
  - **Fusil FAL:** se queda la cadencia de la rama (150 ms) y se toma el multiplicador de cabeza de `main` (2,1).
  - **Francotirador:** se quedan la cadencia y el daño de la rama (900 ms y 68, por debajo del AWP), con la cabeza de `main` (2,35). Son 160 de daño crítico.
  - **Retroceso:** los nuevos `proneMult` de `main`, y también 0,38 para el AWP, que tiene bípode.
  - **Balística de las 7 armas nuevas:** pasa a la escala nueva y con los campos que ahora se piden (`armorPen`, `penPower` y `drawMs`). Cada arma va junto a su par: las escopetas con la de corredera, las pistolas con la Makarov, el fusil de ráfagas con el AK, el de infantería con el FAL y el AWP con el francotirador.
  - Sus multiplicadores a la cabeza siguen en la escala anterior: queda por revisar si se suben como hizo `main` con las demás.
- **`shared/spread.js`:** la dispersión extra de cadera de `main`, más el fusil de ráfagas, el de infantería y el AWP.
- **Disparo (`server/room/combat.js`, `validation.js` y `weapons.js`):**
  - el disparo lleva los dos datos, el alterno (`alt`, el triángulo) y el apuntado (`ads`, que cierra los perdigones);
  - la cadencia usa la de ráfaga y la alterna (`shotCadenceOk`) y respeta el tiempo de desenfundar;
  - el triángulo va antes que el patrón circular de perdigones de `main`.
- **`audio.js`:** el sonido de referencia de las armas nuevas (`shotSoundOf`) con el retraso del sonido por la distancia de `main`.
- **Pruebas:** fallan las 3 de `mapFingerprint`, la de triángulos del Pibe (`rigRegistry`) y `botsMalecon`. Las 5 fallan igual en una copia limpia de `main`.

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
- **HUD:** no muestra cuántas armas hay ni en cuál va nadie, a pedido. Arriba no queda nada: el tiempo se ve debajo del minimapa; al empezar sale «CARRERA DE ARMAS · Todos contra todos», y al subir de nivel el arma cambia en la mano sin ningún aviso. La pantalla final muestra quién ganó, si fue con el machete o por tiempo, y los tres primeros con sus bajas.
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
## Personajes sin huecos en la piel (23 de diciembre de 2026)

Resumen: ningún personaje deja ver ya el fondo a través del cuerpo al animar (todos en 0,05 % o menos, medido de pie, corriendo, trepando y cuerpo a tierra).
- **Costuras cerradas:** cuñado y ejecutiva.
- **Material de dos caras** (`OPEN_SEAMS`): drifter, Petro, Uribe, bollo y guerrillero.
- **Ya eran de dos caras:** pibe, paisa, novia y maga. Por sus rajas se ve la tela de dentro, no el fondo.

- **Ejecutiva:** 31 costuras de axila cerradas con `close_skin_seams.mjs`. Pasó de 0,50 % a 0,03 % y su estiramiento mejoró (`skinStretch`: de 8,6 cm y 18 láminas a 7,8 cm y 29). En `REPAIR_OPTIONS` ya no se corta.
- **Uribe y bollo:** al cerrar, Uribe pasaba de 41 a 128 láminas y el bollo a 12,6 cm (su hueco es la entrepierna bajo la falda). Van de dos caras: de 0,73 % y 0,40 % a 0 %.
- **Guerrillero:** su hueco no venía de las costuras (cerrarlas apenas cambiaba: 1,39 % → 1,30 %). Eran los faldones sueltos de la camisa vistos por debajo. Va de dos caras: de 1,39 % a 0 %.

- Al correr, trepar o ir cuerpo a tierra se veía el fondo por la espalda bajo la axila izquierda, por los costados y por la entrepierna. La causa eran 32 costuras: vértices repetidos en el mismo punto, una copia con pesos del brazo (o de un muslo) y otra del tronco (o del otro muslo). Eran los cortes de `cutWebs`, que evitan que la piel se estire en láminas, pero al mover el brazo las copias se separaban.
- Herramienta nueva `tools/close_skin_seams.mjs` (con `tools/lib/skinSeams.mjs`). Hace dos pasos:
  1. Da a cada grupo de copias el mismo peso, la media de las copias.
  2. Vuelve a difundir los pesos con `fix_skin_weights` sin cortar.
  Así la axila se pliega en lugar de abrirse. Solo toca brazo-tronco y muslo-muslo.
- `character_cunado.glb` rehecho con ella. Medido con el render de caras vistas por dentro en cuatro posturas (de pie, corriendo, trepar y cuerpo a tierra, 8 ángulos): pasó de 1,46 % a 0,07 %, igual que los cuerpos limpios.
- En `REPAIR_OPTIONS` (`fix_skin_weights.mjs`) el cuñado ya no se corta, para que una reparación posterior no vuelva a abrir las costuras.
- Precio: la axila se estira algo más con los brazos arriba. `skinStretch` mide 11,4 cm (dentro del límite de 12) y 103 láminas. Al cuñado se le subió el límite de láminas a 110; en las capturas no se ve estirado.
- Prueba nueva: `test/skinSeams.test.js`. Cuenta las costuras abiertas de cada cuerpo y no deja que suban (`PENDING`). Al cerrar las de otro personaje, se pone su valor a 0.
- **Pibe, paisa y drifter:** cerrar sus costuras estira mucho la piel (su brazo va pegado al costado en un tramo largo). Pibe pasa de 15 a 21 cm y de 40 a 272 láminas; paisa, de 20 a 42 cm; drifter, de 21 a 26 cm. No se cerraron.
- **Drifter y Petro, de dos caras:** eran los dos con material de una cara por los que se veía el fondo (drifter 1,61 %, Petro 0,41 % aun con su forro). Con dos caras quedan en 0 % en las cuatro posturas: por la raja se ve la tela de dentro. Las láminas no cambian. Están en `OPEN_SEAMS` de `tools/ajustes_skins_p2.mjs`, que se los pone y ya no los vuelve a una cara. Petro conserva su forro.
- **Probado y descartado:** un forro general a los dos lados de cada costura, que generalizaba el de Petro. Bajaba el fondo visto de drifter de 1,61 % a 0,72 % con 2400 triángulos más; con dos caras el resultado es 0 % y no añade ninguno.
- **Cómo se midió:** el personaje en las posturas del juego, desde 8 ángulos y dos alturas, dibujado dos veces: con el lado de material que usa el juego y con dos caras. Cuenta como hueco lo que en el segundo dibujo es cuerpo y en el primero es fondo. Correción de la primera revisión: pibe y paisa salieron con huecos porque ese conteo los dibujó de una cara.

## Pantallas de carga con fotos nuevas (23 de diciembre de 2026)

- **Portada (antes del lobby):** los 4 mapas en columnas unidas con degradado y cinco personajes delante (Abelardo, Petro, La garra, Uribe y el cuñado). Tres formas, para que no se recorten los extremos: `splash.jpg` (16:9), `splash_43.jpg` (menos de 3:2) y `splash_movil.jpg` (menos de 4:5).
- **Carga de cada mapa:** 10 fotos por mapa en `client/assets/ui/carga/<mapa>/`, en orden al azar y fundiéndose cada 4,5 s (`client/js/ui/mapLoading.js`). Los sectores del Malecón usan las del mapa entero. Se piden aparte y una a la vez: no alargan la carga.
- **Sin pantalla negra al empezar:** la portada lleva incrustada en `index.html` una miniatura de 1 KB (`tools/lib/portadaMini.mjs`, la rehace `capture_cargas.mjs`) y se precarga; de cada mapa se baja una foto al abrir el juego, que sale en el primer cuadro.
- **Peso:** 4 MB las 40 fotos (WebP 1600×900, menos de 240 KB cada una) y entre 200 y 270 KB cada portada.
- **Cómo se hacen:** `node tools/capture_cargas.mjs` (encuadres en `tools/cargas_vistas.mjs`). `tools/capture_splash.mjs` no servía tres librerías nuevas y el juego no arrancaba con él; corregido. `tools/splash_scene.js` queda para el fondo del lobby; su `captureSplash` pisaría la portada nueva.
- Prueba nueva: `test/fotosCarga.test.js`.

## Salto en tres fases (23 de diciembre de 2026)

Antes el salto en tercera persona era un solo tramo del clip de Meshy a ritmo fijo, para saltar y para caer. No seguía el arco de la física: una caída larga se quedaba congelada en el último fotograma, bajar un bordillo arrancaba el despegue y al aterrizar corriendo el cuerpo pasaba de golpe a la carrera. Ahora (`client/js/player/jumpPhases.js`):

- **Despegue:** las primeras 0,2 s del clip al pulsar (`JUMP_TAKEOFF_S`). Caer de un borde va directo al aire, y un `FALL` de menos de 0,12 s (escalones) sigue con la marcha (`FALL_GRACE_S`).
- **Aire:** nodo nuevo `air` en `soldierAnimGraph.js`. Mezcla tres poses del mismo clip (subiendo, arriba con las piernas recogidas, cayendo con las piernas estiradas) según la velocidad vertical: la del jugador local (`airControl.vy`) o la de la instantánea en los remotos. Las poses se midieron sobre el clip (`JUMP_AIR_POSES`).
- **Aterrizaje según la velocidad de caída** (`landingImpact`):
  - En un salto normal o corriendo, la cadera baja unos centímetros y vuelve. Los pies quedan donde estaban (IK de piernas) y el tronco se adelanta un poco (`applyLandingDip` en `soldierAvatar.js`). Solo cerca de la cámara, como los pies en el terreno.
  - El clip de amortiguar sale solo tras una caída fuerte (más de 9,5 m/s, unos 2 m), casi quieto (menos de 3 m/s). Dura más cuanto más fuerte fue la caída. Antes salía en cada salto de más de 0,6 s y también caminando rápido.
- Fundidos propios del salto (`JUMP_FADE_S`): despegue y aterrizaje 0,08 s, aire 0,14 s.
- Sin el paquete de Meshy, el aire sigue siendo el clip de saltar de siempre.
- Prueba nueva: `test/saltoFases.test.js`. Revisado con capturas del banco de personajes (despegue, subida, arriba, caída larga y los tres aterrizajes).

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
- **Novia, textura nueva:** hecha con Meshy a partir de una imagen de referencia (tela vieja y deshilachada, tono marfil) y puesta sobre las UV de siempre; el rig no cambió. Detalle y archivos de trabajo: [PROGRESO_PERSONAJE_3D.md](docs/personajes/PROGRESO_PERSONAJE_3D.md).
- **Casas del Cocora más anchas:** las fincas modulares v1 y v2, `finca_destructible` y la choza salen 1,3 veces más anchas (`casa.json` `{ "ancho": 1.3 }`, opción nueva de `tools/bake_casas_3d.mjs`); la altura no cambia. El espacio libre sobre la cabeza ya era de 2,4 a 4,5 m en las plantas bajas. Áreas pisables: choza 19→37 m², finca 75→133, modular v1 29→59, modular v2 42→89. Las 9 casas siguen colocándose en 24 semillas. Las puertas dobles pueden medir hasta ~2,4 m (se derriban con la jamba de su lado). Hubo que regenerar las huellas del mapa (`test/fixtures/mapFingerprint.golden.json` y `DEFAULT_MAP_FINGERPRINT`).
- **Árbol de niebla:** las mismas hojas con forma (1 918 → 2 660 triángulos; son 225 y no tienen versión lejana: en una vista de bosque el fotograma tarda ~11 % más). Los racimos de los dos árboles quedan dentro de su caja original, así no cambian de tamaño.
- **Árbol de selva:** hojas con forma (racimos recortados, `tools/build_jungle_leaves.mjs`; 2 998 → 2 782 triángulos) y raíces que siguen el terreno en pendiente (`client/js/world/treeRoots.js`, solo dibujo: la colisión no cambia). El hueco máximo bajo las raíces pasa de 3,2 a 0,8 m. La versión lejana del árbol no cambia.
- **Petro, hueco en la espalda del saco:** los cortes de la axila (los que evitan que el brazo arrastre la tela) dejaban ver el fondo al apuntar y correr. `character_daniel.glb` lleva ahora un forro por dentro (670 triángulos, pesos de columna, total 11 138) que lo tapa; las láminas no cambian (59). Queda una abertura pequeña al nadar.
- **El Pibe, machete en el cinto:** con la pantaloneta que vuela la hoja quedaba a 10-13 cm de la pierna; ahora `rigRegistry.js` le limita lo que sale la cadera (`holster.beltMaxOut`, 0,14 m) y queda a 1-8 cm. `measureHolsterFit` acepta esa excepción para cualquier personaje.
- **Cobertura baja sin asomarse:** los brazos son del clip `anim_cubrirse_bajo`; la guardia del arma ya no los aplasta (`tpCarry.js`, `coverLow`). Prueba de regresión del conjunto: `test/animPipeline.test.js`.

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

Sobre `docs/auditorias/AUDITORIA_ANIMACIONES_PERSONAJES.md`. Lo ve todo jugador en tercera persona y lo ven los demás.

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

## 21. Balística y armas, fase 1

Fase 1 de [docs/DISENO_BALISTICA_Y_ARMAS.md](docs/DISENO_BALISTICA_Y_ARMAS.md) (sección 4). Cambia el balance: daño, chaleco y caída de la bala.

- **Zonas del cuerpo** (`shared/hitbox.js`): pecho 1, abdomen 0,92 (antes 1,1, más que el pecho), brazo 0,68, pierna 0,72.
- **Chaleco** (`shared/armor.js`): solo cubre pecho y abdomen. De cada bala, la parte `armorPen` del arma va directa a la salud y el resto al chaleco. `absorbWithArmor` recibe ahora la zona (`server/room/combat.js`).
- **Tabla de armas** (`shared/config.js`, tabla 2.2 B): daño, multiplicador de cabeza, velocidad (295 a 860 m/s), gravedad propia de cada bala (13,2; 12,5 las pesadas; 14,5 la escopeta) con `gravityScale` en 1, puesta a cero, caída de daño, `armorPen`, `penPower` (aún sin uso, para la fase 2) y `drawMs`. La escopeta tira 9 perdigones de 13,5.
- **Tiempo de sacar el arma**: al cambiar, el servidor guarda `weaponReadyAt` (`playerActions.js`) y no acepta tiros antes, con 80 ms de margen por la red. El cliente espera lo mismo (`weapons.js`). Los bots no pasan por ese control.
- **RPG-7**: crucero de 72 a 92 m/s (`shared/heavyFlight.js`).
- **Machete**: 38 de daño, 45 a las puertas (`doorDamage`) y nada al tanque (`armoredImmune`).
- **M2 .50**: cada tiro le quita 14 a un fragmento de casa destructible (`houseChunkDamage`, `erodeHouseChunk` en `server/room/interactables.js`). Al llegar a 0 cae como con una explosión.
- No se hizo: el cuchillo con 34 de daño y 340 ms. Las variantes del machete solo cambian el modelo y no tienen estadísticas propias.
- Pruebas: `balisticaFase1` (nueva); `armor`, `hitbox`, `armasMirasBalistica` y `armasV1` actualizadas a los valores nuevos.

## 22. Balística y armas, fase 2: balas con tiempo de vuelo

Fase 2 de [docs/DISENO_BALISTICA_Y_ARMAS.md](docs/DISENO_BALISTICA_Y_ARMAS.md) (2.3, 2.4 y sección 4). Las balas dejan de ser instantáneas.

- **`shared/bulletSim.js`** (nuevo, puro): `BulletPool` de 256 balas en arrays planos con *swap-remove*, avance por la parábola exacta y barrido de la cuerda entre P(t) y P(t + 50 ms). También trae la regla de perforación de un salto. `shared/ballistics.js` saca la velocidad de salida a `bulletLaunchVelocity`, la misma para el pool y para `computeBulletPath`.
- **`server/room/bullets.js`** (nuevo, métodos de la sala):
  - Al disparar, el primer tick (15–43 m) se resuelve en el acto con el rebobinado de siempre; lo que sigue volando avanza en `updateBullets` en cada tick.
  - Los blancos se prueban en `now − ping` (hasta 300 ms): quien dispara solo adelanta la mira por el vuelo de la bala.
  - Los perdigones de un mismo tiro que caen en el mismo tick se suman en un golpe.
- **`server/room/combat.js`**: el bucle de rayos pasó a `bullets.js`. `SHOT_FIRED` sale en el acto con el impacto calculado (para la trazadora). Si la bala cae en otro sitio porque alguien se cruzó o se apartó, `BULLET_IMPACT` lo corrige y el cliente dibuja el impacto real (`main.js` → `onBulletImpact`).
- **Perforación** (un salto por bala):
  - Vidrio: lo atraviesa toda bala (0,85–1× de daño). Antes paraba hasta la .338.
  - Contraventana: penPower 1 o más (0,65–0,85×).
  - Puerta, baranda de balcón y cerca de madera: penPower 2 o más (0,55–0,85× y −25 % de velocidad).
  - Lo demás para la bala.
- **Bots** (`bots.js`): ya no tiran recto. Suben la mira lo que cae la bala (`bulletDropAt`) y se adelantan por el vuelo, con un error según la dificultad.
- **Costo:** con 84 balas en el aire a la vez, `updateBullets` tarda 2,2 ms por tick de media y 4 ms en el p95. El cliente no dibuja nada nuevo. El pool no asigna memoria por bala; `raycastVoxels` sigue creando su objeto de resultado en cada tramo, como antes.
- **Falta (fase 3):** la trazadora todavía se dibuja entera al disparar, no viaja.
- Pruebas: `bulletSim` (nueva).

## 23. Balística y armas, fase 3: trazadoras viajeras, impactos por material y sonido a 343 m/s

Fase 3 de [docs/DISENO_BALISTICA_Y_ARMAS.md](docs/DISENO_BALISTICA_Y_ARMAS.md).

- **Trazadora viajera** (`client/js/world/effects.js`, `sky.js`, `world.js`):
  - Antes era una línea entera de 80 ms. Ahora es un segmento ámbar (#fcd34d) de v₀ × 22 ms que recorre la parábola exacta entre la boca y el impacto, a la velocidad del arma.
  - Va en el mismo `LineSegments` de siempre, una llamada de dibujo, y no crea objetos por fotograma. El pool pasa de 36 a 128.
  - Silenciada y subsónica (pistola, revólver, MP5, escopeta): casi transparente.
  - El machete y la repetición siguen con la línea entera.
- **Impacto al llegar la punta** (`main.js` → `bulletImpactAt`): el hueco, el polvo o la sangre y su sonido salen cuando la trazadora toca. Si una trazadora se reutiliza antes de llegar, su impacto sale en ese momento. `BULLET_IMPACT` usa la misma función.
- **Impactos por material** (`client/js/world/gunFx.js`, con el material de `decals.js` / `sfxRegistry.impactMaterial`):
  - Agua: salpicadura blanca donde la bala cruza la superficie, sin hueco.
  - Metal (vehículos, contenedores): chispas vivas, sin polvo.
  - Madera: astillas marrones.
  - Tierra y pasto: polvo oscuro.
  - Piedra: lo de antes, con menos chispas.
  - Vidrio: esquirlas claras.
  - Cada astilla toma el color de su material (color por instancia); las chispas y el polvo no pasan de los 4 sprites de antes. Se quitaron los objetos temporales de las vainas, astillas, chispas y humo.
- **Sonido** (`client/js/audio/audio.js`, `shotMix.js`, `sfxEngine.js`):
  - El disparo ajeno se agenda en el reloj de audio a d / 343 m/s, hasta 1,2 s, con eco exterior pasados 65 m.
  - El chasquido de la bala suena cuando pasa de verdad (`ca.t × tiempo de vuelo`). Primero llegan el chasquido y el impacto, luego el disparo.
  - Lanzadores y silenciados también esperan su sonido.
- **No existía:** el límite adaptativo de 55 m del diseño. `MAX_FX_DISTANCE` sigue en 90 m fijos.
- **Medido en Práctica:**
  - Una ráfaga de M60 sintética: 422 → 423 llamadas de dibujo, 39,5 → 41,5 FPS; las 42 trazadoras dispararon su impacto.
  - Los impactos a 35 m suman lo mismo que antes o menos (piedra +23, metal +4).
- Pruebas: `shotMix` (retardo y eco); `audioEngine` ajustada al retardo.

## 24. Balística y armas, fase 4: bloom, dispersión de cadera, escopeta circular y retroceso

Fase 4 de [docs/DISENO_BALISTICA_Y_ARMAS.md](docs/DISENO_BALISTICA_Y_ARMAS.md).

- **Bloom** (`shared/spread.js` → `bloomAfterShot`, `decayBloom`):
  - Cada disparo abre el cono de los siguientes hasta un tope por arma. Al dejar de disparar se recupera de forma exponencial (τ = 0,28 s).
  - Una ráfaga larga del M4 de cadera abre el cono ×1,7; apuntando pesa el 40 %.
  - El cliente lo lleva en `weapons.js`, que lo pone a cero al cambiar de arma; la cruz lo muestra.
- **Dispersión de cadera:** +0,018 el M4, +0,022 el AK y +0,032 la M60. El francotirador pasa de 0,05 a 0,07 para seguir siendo claramente peor sin mira.
- **Escopeta:**
  - El cliente manda `ads` en el disparo; pasa por `validation.js` y `combat.js` lo usa como `shooter.adsShot`. Apuntando, el patrón se cierra.
  - Los 9 perdigones van en patrón circular (`pelletOffset`): 2 en un anillo interior y 7 en el exterior, girado al azar en cada tiro, con un poco de juego. Ya no quedan huecos en el centro.
- **Retroceso** (`shared/recoil.js`, `weapons.js`):
  - Cuerpo a tierra ×0,52, mejor que agachado (0,8), y ×0,38 con bípode (M60 y francotirador: `proneMult` en `RECOIL_PATTERNS`).
  - Moviéndose a más de 1,2 m/s o en el aire, ×1,22.
- **Medido en Práctica:** 12 tiradores simulados alrededor del jugador, con fusiles, M60, MP5, escopeta, pistola y francotirador (792 disparos en 8 s): 38,6 FPS contra 38,2 sin disparos, sin más llamadas de dibujo (407 contra 421 de media) y sin errores.
- Pruebas: `dispersionRetroceso` (nueva); `hitbox` ajustada al M4 de cadera.

## 25. Personajes: misma altura de cabeza y registro de excepciones (auditoría de skins, fase P0)

Informe: [AUDITORIA_INDIVIDUAL_SKINS.md](docs/personajes/AUDITORIA_INDIVIDUAL_SKINS.md).

- **Escala sin sombrero ni pelo.** Antes la caja completa del cuerpo medía 1,78 m, así que el sombrero de la paisa la dejaba 11 % más baja y el de la maga la agrandaba ×1,148. Ahora el hueso `head_end` queda a 1,744 m en los 20 personajes (`bodyScale` en `soldierAvatar.js`). Sin `head_end` o con `heightFrom: 'box'` se usa la caja de antes.
- **`client/js/player/rigRegistry.js`** (nuevo): excepciones opcionales por skin (`heightFrom`, `scaleOverride`, `family`, `fingers`, `hipsRest`, `handMount` ya aplican; `bodyOffsetZ` y `reachScale` están reservados y aún no los usa nadie). Un personaje nuevo sigue necesitando solo su `.glb` y una línea en `characterModels.js`. Hoy solo trae La Garra (`fingers: false`). No se movió ningún `.glb`.
- **Centro de palma** (`palmMeasure.js`, nuevo): descarta los vértices que se apartan de lado (mangas anchas). La empuñadura de la novia pasa de 4,6 a 3,3 de lado. El recorte de «60 % hacia el antebrazo» quedó **desactivado** (`PALM_KEEP_FRACTION = 1`): movía la empuñadura de todos 3,5 cm hacia los dedos, incluido el soldado base, y no acercaba a la novia ni a la ejecutiva al base. Sigue pendiente su palma corta (~8,5 frente a 12,9 del base).
- **Herramientas**: `tools/lib/avatarNode.mjs` ahora carga los 20 cuerpos (antes 15 de ellos caían al soldado base y salían con sus números) y `skinStretch.mjs` mide también `vault`, `trepar` y `abatido`. Con los cuerpos reales, el peor estiramiento es el de la novia (215 láminas, 22 cm), seguida de la paisa (80) y Petro (67).
- Pruebas nuevas: `test/rigRegistry.test.js`.

## 26. Personajes: reparación de pesos y limpieza de .glb (auditoría de skins, P1 y P2)

Detalle y tabla antes/después: [PROGRESO_AJUSTES_SKINS.md](docs/personajes/PROGRESO_AJUSTES_SKINS.md).

- **Pesos reparados** (`tools/fix_skin_weights.mjs`) en novia, drifter, guerrillero, Petro, montana, pibe y ejecutiva. Mejoran, pero ninguna llega a la meta de ≤ 12 láminas y ≤ 10 cm (solo el máximo de ejecutiva). Lo que queda viene de la falda (novia), de la pose de trepar (drifter, montana) y de la malla de pocos triángulos (paisa, guerrillero).
- **`bodyOffsetZ`** (novia, montana, guerrillero, maga) lleva el cuerpo hacia atrás en `soldierAvatar.js`; **`reachScale`** multiplica lo que se adelanta la clavícula de apoyo (paisa y maga mejoran; los demás no).
- **`tools/ajustes_skins_p2.mjs`** (nuevo): neblina y pibe a ≤ 25 000 triángulos, sin clips sueltos en los 3 uniformes y `doubleSided: false` en los cuerpos cerrados. Los `.glb` cambiaron de contenido, no de ruta.
- Pruebas: `rigRegistry.test.js` (registro, triángulos y clips), `skinStretch.test.js` (límites) y `reviveDistance.test.js` (la regex del cuerpo admite `bodyOffsetZ`).

## 27. Banco de capturas de los personajes

- `node tools/capture_personajes.mjs <carpeta> [--poses a,b] [--ids novia,maga] [--vistas frente,lado,espalda]` (`tools/capture_personajes.html` + `.mjs`): los 20 cuerpos reales con sus clips en 22 posturas (idle y apuntar con fusil y pistola, caminar, sprint, agachado, cuerpo a tierra, saltar, deslizar, vault, trepar, nadar, abatido, curarse, recargar, caída libre, paracaídas y 4 bailes). Una imagen por postura, vista y grupo de 5 personajes, más `index.html`. Luz neutra: no reproduce el contorno ni las sombras del juego. Salida en `capturas/` (ignorada por git).

## 28. Huesos colgantes de falda (prototipo, sin aplicar a ningún personaje)

- `client/js/player/secondaryBones.js` (nuevo, con prueba): un resorte mueve los huesos `Skirt_0..N` de un cuerpo (punta que queda atrás con el movimiento, giro máximo, gravedad suave); `soldierAvatar.js` lo llama al final de `applyProceduralPose`. Un cuerpo sin esos huesos no paga nada.
- `tools/add_skirt_bones.mjs` (nuevo): añade los huesos a un `.glb` y reparte parte de los pesos de la falda. **Probado en la Novia y descartado**: con solo 20 % de peso en los huesos nuevos, las láminas de piel pasaban de 145 a 767 (de 16 a 58 en reposo), aun con los huesos quietos. El `.glb` de la Novia quedó como estaba. Un reparto automático por altura y sector no basta: el peso de la falda hay que pintarlo a mano.

## 29. Blender para pulir personajes (herramientas)

- Blender 4.5 LTS instalado con winget (`C:\Program Files\Blender Foundation\Blender 4.5\blender.exe`). No lee `EXT_meshopt_compression`: `tools/blender/convertir.mjs abrir|cerrar` descomprime el `.glb` del juego para Blender y lo vuelve a comprimir.
- `tools/blender/inspeccionar.py`: informe de malla, triángulos, influencias por vértice y pesos sin repartir (`blender -b --python tools/blender/inspeccionar.py -- plano.glb salida.json`). Los 20 cuerpos no tienen vértices sin peso ni con suma distinta de 1; la Novia es la que más vértices tiene con 4 influencias (51 %).
- **Experimental, sin aplicar:** `pesos_automaticos.py` (pesos por calor de Blender, en una copia soldada de la malla) y `aplicar_pesos.mjs` (los mezcla con los del juego). En la Novia los pesos por calor dieron 4 000 láminas y estiramientos de más de 1 m (el calor asigna la tela a huesos lejanos), así que no se usan. Los `.glb` del juego no cambiaron.
- `tools/blender/vestido_corto.py`: corta el vestido de la Novia a la rodilla y le genera piernas y pies sencillos con pesos. Funciona (se anima), pero las piernas salen como cajas blancas y las láminas no bajan (150 frente a 145). No aplicado.
- `tools/blender/abrir_personaje.py` (abre un personaje en Blender con los huesos al tamaño real, sin la esfera del importador, o lo guarda en un `.blend`), `exportar_pose.mjs` + `aplicar_pose.py` (reproducen en Blender una pose del juego, p. ej. «curarse»), `injertar_pesos.mjs` (pasa pesos pintados en Blender a una sola zona) y `medir.mjs` (mide un `.glb` exportado, postura por postura, junto a una referencia). Con ellos se probó a mano a Petro: pintar más peso de brazo en las axilas empeoró el estiramiento (31 cm frente a 15); el `.glb` del juego no cambió.
- [ENCARGO_ARTISTA_3D.md](docs/personajes/ENCARGO_ARTISTA_3D.md): lo que queda por hacer a mano en Blender, con reglas del juego, orden de trabajo y cómo comprobarlo.

## 30. Color de la Novia

- `colorScale` en `rigRegistry.js` (0,5 para la Novia) oscurece el color del cuerpo en `soldierAvatar.js`. Con el vestido casi blanco, el sombreado toon del juego lo quemaba y se veía una silueta lisa; ahora se distinguen los pliegues del vestido y del velo. Se verificó en el lobby del juego. Se puede subir hacia 0,6 si se prefiere más blanco.
- El fusil que cruza la cara de Pibe al apuntar no es un fallo de su pose: todos apuntan igual y su melena rizada es la que choca con la culata. No se tocó.

## 31. Borde de silueta en los personajes (calidad alta)

- `client/js/player/charOutline.js` (nuevo): segunda copia de la malla con piel, con las caras al revés y empujada 1 cm a lo largo de las normales, en casi negro. Comparte geometría y esqueleto con el cuerpo y el material es uno solo. `soldierAvatar.js` la añade en los avatares ajenos cuando el preset lleva `outline: true`, que hoy solo es **alta** (`core/quality.js`). El avatar propio no la lleva (su material se funde al acercar la cámara).
- Cuesta un segundo dibujo de cada cuerpo (hasta 25 000 triángulos más por jugador cercano): por eso no está en media. Con WebGPU no tiene efecto (no usa `onBeforeCompile`); la copia queda tapada por el cuerpo. No se midió en una GPU real.
- Hallazgo: el postproceso ya incluía bloom, saturación, contraste y viñeta (`core/postFx.js`, calidades media y alta); no se tocó.
- `tools/capture_personajes.mjs` acepta `--calidad alta` para ver el borde.

## Resumen de la línea de trabajo de personajes (auditoría de skins)

Ver [AUDITORIA_INDIVIDUAL_SKINS.md](docs/personajes/AUDITORIA_INDIVIDUAL_SKINS.md), [PROGRESO_AJUSTES_SKINS.md](docs/personajes/PROGRESO_AJUSTES_SKINS.md) y [ENCARGO_ARTISTA_3D.md](docs/personajes/ENCARGO_ARTISTA_3D.md). Lo que queda: pesos, falda y pelo de varios personajes necesitan trabajo manual de un artista; ningún método automático probado (reparto por sectores, pesos de Blender, suavizado de brazos) mejoró la piel.

## 32. Migración del servidor a Rust: fase 1a

No cambia el juego. Mide los riesgos de la fase 1 ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1a»).

- **Rapier:** el de Rust (`rapier3d 0.36.1`) da los mismos 200.000 rayos que el WASM del juego en los cuatro mapas. El servidor de Node sigue en JavaScript hasta la fase 2.
- **Matemáticas:** `cocora-math` reproduce bit a bit el ruido de `shared/math.js` y 17 de las 21 funciones de `Math` que usa `shared/`. `sin`, `cos`, `pow` y `atan2` de V8 no se pueden reproducir, así que `shared/` usa ahora las suyas (`shared/detMath.js`, puerto de `libm`), iguales bit a bit en Node, navegadores y Rust. Cambia 288 llamadas en 36 archivos de `shared/`; los mapas se mueven como mucho 1,1·10⁻¹¹ m. ESLint prohíbe `Math.sin`, `Math.cos`, `Math.pow`, `Math.atan2` y `**` en `shared/`.
- **`Math.pow` difería entre sistemas:** V8 usa el de la biblioteca C, así que un servidor Linux y un cliente Windows podían generar los objetos del mapa con un ULP de diferencia (esperado; medido solo en Windows con Node 24). Con `dpow` ya no.
- **WASM desde Node:** `npm run wasm` compila `rust/cocora-wasm` en `shared/wasm/` (no va a git). Da lo mismo que JS y, para el ruido, tarda el doble.

Se regeneró `test/fixtures/mapFingerprint.golden.json` (cambian `colliders`, `exclusion` y `props` en un ULP). Esas 3 pruebas fallaban en Linux; si la causa era `Math.pow` o `Math.sin`, ahora deberían pasar (sin comprobar en Linux).

Archivos: `shared/detMath.js` (nuevo) y 36 archivos de `shared/` que lo usan, `eslint.config.js`, `rust/cocora-math/src/{js,noise,grid,geom}.rs`, `rust/cocora-rapier-paridad/`, `rust/cocora-wasm/`, `tools/rust/{vectoresMath,vectoresRuido,escenaRapier,compilarWasm}.mjs`, `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml`, `detMath`, `cocoraWasm` y `mapFingerprint`.

## 33. Migración del servidor a Rust: fase 1b

No cambia el juego. El crate nuevo `rust/cocora-map` genera el terreno base del Valle del Cocora y el cauce del río igual que `shared/`, bit a bit ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1b»).

- Misma malla de alturas y superficies en cinco semillas, mismas consultas de suelo y mismo nivelado de plataformas (incluidas las 25 del mapa por defecto).
- Rust la genera en 63 ms; Node, en 197 ms. Desde Node, el WASM tarda unos 65 ms.
- Los datos que lee el terreno se hornean con `node tools/rust/hornearValle.mjs`. El CI avisa si quedan viejos, y también si alguien cambia el terreno en `shared/` sin cambiar el puerto.
- La fase 1 tiene ahora seis subfases: la 1c son las estructuras y props del Valle.

Archivos: `rust/cocora-map/`, `rust/cocora-wasm/src/lib.rs`, `tools/rust/{hornearValle,vectoresValle}.mjs`, `test/cocoraWasm.test.js`, `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 34. Migración del servidor a Rust: fase 1c-1

No cambia el juego. `rust/cocora-map` arma ahora también las estructuras del Valle del Cocora igual que `shared/map/buildings.js`, bit a bit ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1c-1»).

- Cuevas, puentes, plaza con el árbol de Navidad, troncos, ruinas, monumento, cráter con el helicóptero, edificaciones de época y casas destructibles con puertas, vidrios, contraventanas y botín, más los acantilados finales. En cinco semillas son iguales las 22 secciones del contexto y toda la traza de mutaciones (cada caja, cilindro, nivelado, exclusión y botín, en el mismo orden).
- También los índices espaciales de colisiones y exclusión, `toFixed` y `getGroundHeightAt` con los puentes (con tramos caídos).
- Rust arma las estructuras en 29 ms; Node, en 66 ms.
- Los datos grandes (proxys de colisión, casas, puentes y eventos) se hornean a un binario, `rust/cocora-map/datos/estructuras.bin` (307 KB), con `node tools/rust/hornearValle.mjs`. El CI avisa si queda viejo y si alguien cambia las estructuras en `shared/` sin cambiar el puerto.
- La 1c quedó partida en dos; la 1c-2 está en la sección 35.

Archivos: `rust/cocora-map/` (`src/{huella,datos,espacial,ayudantes,contexto}.rs`, `src/estructuras/`, `datos/`), `rust/cocora-math/src/js.rs` (`to_fixed`), `rust/cocora-wasm/src/lib.rs`, `tools/rust/{huellaValle,hornearValle,vectoresValle,vectoresMath}.mjs`, `test/cocoraWasm.test.js`, `.github/workflows/rust.yml`, `.gitattributes` y `.gitignore` (las trazas de `rust/cocora-map/tests/data/trazas/` no van a git). Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 35. Migración del servidor a Rust: fase 1c-2

No cambia el juego. `rust/cocora-map` arma ahora el mapa completo del Valle del Cocora: el mismo que `generateMap(seed, 'cocora')`, bit a bit ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1c-2»). Con esto la fase 1c queda cerrada.

- Los props de `shared/map/props.js`: rocas, cercas, cobertura, vegetación, fauna, bancos, faroles, senderos y escalinatas. En cinco semillas son iguales las 27 listas, las colisiones, las exclusiones, los arbustos de sigilo, la fauna y toda la traza de mutaciones.
- Las formas de las rocas y los troncos (`rockShape.js`, `natureColliders.js`), cuyos contornos se hornean con `node tools/rust/hornearValle.mjs`.
- El mapa armado (`assembleMap`), con sus consultas de piso, agua, arbustos, botín (con `resolveSlidingHorizontal`) y bloques. El hash del mapa entero, que incluye 3.500 respuestas de esas consultas, es el mismo que en Node.
- Rust arma el mapa completo en 97 ms; Node, en 264 ms.
- El CI vigila también `props.js`, `rockShape.js`, `natureColliders.js`, `mapGen.js`, `mapRegistry.js`, `maps.js`, `physics/collision.js`, `sights.js` y `suppressor.js`.

Archivos: `rust/cocora-map/` (`src/{formas,deslizar,mapa,contexto}.rs`, `src/props/`, `src/valle_datos.rs` generado), `rust/cocora-wasm/src/lib.rs` (`valle_huella_mapa`), `tools/rust/{huellaValle,hornearValle,vectoresValle}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 36. Migración del servidor a Rust: fase 1d-1

No cambia el juego. `rust/cocora-map` arma ahora los dos escenarios pequeños, Pueblo atómico y Carguero, iguales bit a bit a los de `generateMap` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-1»). La fase 1d se partió: el Gran Malecón queda para la 1d-2.

- Los datos de los escenarios (modelos del Pueblo, contenedores y barco) se hornean con `node tools/rust/hornearEscenarios.mjs`.
- Pueblo atómico: casas, cercas, árboles, objetos, choques, paredes del borde, zona y botín.
- Carguero: el barco con sus puertas y vidrios, las pilas con la marca de cada contenedor, el suelo con y sin `refY`, las salidas de cada bando y el botín.
- En cinco semillas son iguales todas las secciones y 3.600 respuestas de las consultas, y con ellas el hash del mapa.
- Las consultas del mapa pasaron a un rasgo común (`ConsultasMapa`) que usan el Valle y los escenarios.
- Rust arma el Pueblo en 0,6 ms y el Carguero en 2,9 ms; Node, en 24 ms y 16 ms.
- El CI vigila también `shared/map/scenarios/` y `shared/map/containers.js`.

Archivos: `rust/cocora-map/` (`src/consultas.rs`, `src/escenarios/` con `datos.rs` generado, y cambios pequeños en `mapa.rs`, `espacial.rs`, `terreno.rs` y `lib.rs`), `rust/cocora-wasm/src/lib.rs` (`escenario_huella_mapa`), `tools/rust/{huellaEscenarios,hornearEscenarios,vectoresEscenarios}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 37. Skills del proyecto para Claude Code

No cambia el juego. En `.claude/skills/` quedan seis skills para que los Claude de todos los desarrolladores trabajen igual. Claude las carga solo cuando la tarea es de su tema:

- `cocora-desarrollo`: convenciones (idioma, módulos, encabezados, JSDoc, constantes), código limpio, reglas de mapas y cómo cerrar una tarea y escribir un commit.
- `cocora-arquitectura`: servidor autoritativo, `shared/` determinista y los patrones en uso: sala por mezclas, tick fijo, predicción y reconciliación, validación en el borde, registros, generadores por pasos, índices espaciales e instancias. Trae recetas para una acción nueva, un dato de la instantánea, un objeto del mapa y un mapa nuevo.
- `cocora-dependencias`: las librerías consolidadas del proyecto y qué revisar antes de agregar o actualizar una (npm o crate).
- `cocora-pruebas`: `node:test`, nombres de las pruebas, pruebas inestables, Playwright y verificación en el navegador.
- `cocora-rust-paridad`: reglas para portar a Rust bit a bit y cómo se demuestra la igualdad.
- `cocora-assets-3d`: ambientación de época, modelos reales, créditos, optimización y colisión horneada.

`.claude/` entra a git salvo `launch.json` (tiene la contraseña de admin de pruebas) y `settings.local.json`, que quedan en `.gitignore`. `CLAUDE.md` dice cuándo usar cada skill.

## 38. Migración del servidor a Rust: fase 1d-2a

No cambia el juego. `rust/cocora-map` arma ahora los sectores Central y Norte del Gran Malecón, iguales bit a bit a los de `generateMaleconMap` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2a»). El Malecón se partió en tres: siguen la Zona Sur (1d-2b) y el mapa unido (1d-2c).

- Los datos del Malecón se hornean a `rust/cocora-map/datos/malecon.bin` con `node tools/rust/hornearMalecon.mjs`.
- Central y Norte: barandas, miradores, muro de la orilla, palmeras y mangles, destructibles, Luna del Río, carrusel, botín, rejillas y las consultas propias del Malecón.
- El reloj de atracciones mueve las cabinas y los caballos igual que en JS.
- En cinco semillas son iguales las 43 secciones y 3.249 respuestas de las consultas, y con ellas el hash del mapa.
- `deslizar_horizontal` recibe ahora el `worldHalf` del mapa (el Valle pasa el suyo).
- Rust arma cada sector en 2,3 ms; Node, en 8 a 9 ms.
- El CI vigila también `shared/map/malecon*.js`, `ferrisRide.js` y `shared/fruitTrees.js`.

Archivos: `rust/cocora-map/` (`src/malecon/`, `datos/malecon.bin` generado, y cambios pequeños en `datos.rs`, `deslizar.rs`, `consultas.rs`, `espacial.rs` y `lib.rs`), `rust/cocora-wasm/src/lib.rs` (`malecon_sector_huella`), `tools/rust/{huellaMalecon,hornearMalecon,vectoresMalecon}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 39. Migración del servidor a Rust: fase 1d-2b-1

No cambia el juego. `rust/cocora-map` arma ahora el trazado y el suelo de la Zona Sur del Gran Malecón, iguales bit a bit a los de `maleconSouthLayout.js` y `generateMaleconMap(seed, 'malecon_sur')` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2b-1»). La Zona Sur se partió en dos: siguen sus colisionadores y piezas móviles (1d-2b-2).

- Las constantes exportadas de `maleconSouthLayout.js` se hornean en `malecon.bin` con `node tools/rust/hornearMalecon.mjs`.
- Trazado: franjas del malecón, orilla real, caños y su bifurcación, rotonda de la Aleta, Calle 72 y mando del puente levadizo.
- Zonas: bodegas, patios, vías, plazas, arena, parqueadero y reubicación del botín y los vehículos.
- Suelo: alto del terreno, superficie, agua, orilla, corriente, rejillas, lugares, botín y vehículos.
- Son iguales los 7.250 casos del trazado y las zonas, y en cinco semillas las 16 secciones sin colisionadores y las 4.101 consultas del suelo.
- Rust arma el suelo del Sur en 16 ms; Node arma el sector entero, con sus colisionadores, en 310 ms.
- `southContext` se compara ahora sin sus funciones también en Central y Norte, donde es `null` (sus vectores no cambian).

Archivos: `rust/cocora-map/src/malecon/sur/` (nuevo), cambios pequeños en `malecon/{corredor,datos,mod,sector}.rs`, `datos/malecon.bin` generado, `tools/rust/{huellaMalecon,vectoresMalecon,geometriaSur}.mjs` y `rust/cocora-map/tests/malecon_sur_paridad.rs`. Pruebas: `cargo test --manifest-path rust/Cargo.toml`.

## 40. Migración del servidor a Rust: fase 1d-2b-2

No cambia el juego. `rust/cocora-map` arma ahora la Zona Sur entera del Gran Malecón, igual bit a bit a `generateMaleconMap(seed, 'malecon_sur')` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2b-2»). Con esto los tres sectores tienen puerto; sigue el mapa unido (1d-2c).

- Colisionadores del paseo, los puentes, el levadizo, la Aleta, la zona industrial, la plaza y el lado ciudad, en el mismo orden que JS.
- Piezas móviles del parque (carros chocones, sillas voladoras y barco) y tablero levantado del levadizo.
- El reloj de atracciones apaga la baranda del tablero con el puente arriba, como `updateSouthClock`.
- En cinco semillas son iguales las 43 secciones, las 3.291 consultas (con 42 pasos del levadizo) y el hash del mapa, con 20.811 colisionadores.
- `malecon_sector_huella` del WASM acepta `malecon_sur`.
- Rust arma el Sur en 29 ms; Node, en 337 ms.

Archivos: `rust/cocora-map/src/malecon/sur/{paseo,industria,ciudad,parque,colisiones}.rs` (nuevos), cambios en `malecon/{mod,moviles,muro,sector}.rs` y `sur/{mod,suelo,trazado,zonas}.rs`, `rust/cocora-wasm/src/lib.rs`, `tools/rust/{huellaMalecon,vectoresMalecon,piezasSur}.mjs`, `rust/cocora-map/tests/malecon_sur_piezas.rs`, `malecon_paridad.rs` y `test/cocoraWasm.test.js`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 41. Migración del servidor a Rust: fase 1d-2c-1

No cambia el juego. `rust/cocora-map` tiene los datos del mapa unido del Gran Malecón y sus piezas sueltas, iguales bit a bit a las de `maleconUnified.js` y `skatepark.js` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2c-1»). El mapa unido se partió en dos: sigue el ensamblado y el hash de `generateMap(seed, 'malecon_rio')` (1d-2c-2).

- Datos horneados: constantes del mapa unido, rejilla del skatepark y fases largas de la tormenta (55 piezas en `malecon.bin`).
- Tramos, límites, zona de tormenta y límite del mapa.
- Bosquecitos y mallas de las urbanizaciones del Norte y del Central, y choques de los extremos.
- Piso del skatepark y bodegas del Norte con su botín (la zona industrial del Sur acepta otra lista de bodegas).

Archivos: `rust/cocora-map/src/malecon/unido/` (nuevo), cambios en `malecon/mod.rs` y `sur/{industria,zonas}.rs`, `tools/rust/{huellaMalecon,vectoresMalecon,geometriaUnido}.mjs`, `rust/cocora-map/tests/malecon_unido_piezas.rs` (nuevo) y `malecon_paridad.rs`. Pruebas: `cargo test --manifest-path rust/Cargo.toml`.

## 42. Migración del servidor a Rust: fase 1d-2c-2

No cambia el juego. `rust/cocora-map` arma ahora el Gran Malecón entero, igual bit a bit a `generateMap(seed, 'malecon_rio')` en cinco semillas, contando sus consultas (la geometría del Malecón no depende de la semilla: entre semillas solo cambia el botín) ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2c-2»). Con esto se cierra la fase 1d: todos los mapas tienen puerto. En Rust se arma en 92 ms; en Node, en 721 ms.

- Los tres sectores colocados en sus tramos: el índice de cada sector sigue siendo el suyo y el del mapa unido guarda una copia, que se mantiene igual con cada tick del reloj.
- Lo que solo tiene el mapa unido: franjas y mallas del lado ciudad, bodegas del Norte, límites, choques, piezas mudadas, skatepark y monte del Sur.
- Árboles, destructibles, atracciones, hitos, botín, vehículos, suelo, rejillas y consultas, también como WASM (`malecon_sector_huella(seed, 'malecon_rio')`).

Archivos: `rust/cocora-map/src/malecon/unido/{colocar,mapa,piezas,monte,suelo,listas,secciones}.rs` (nuevos), cambios en `malecon/{moviles,sector,datos}.rs`, `espacial.rs`, `huella.rs` y `unido/{mod,borde}.rs`, `rust/cocora-wasm/src/lib.rs`, `tools/rust/{huellaMalecon,vectoresMalecon}.mjs`, `rust/cocora-map/tests/malecon_unido_paridad.rs` (nuevo) y `test/cocoraWasm.test.js`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 43. Migración del servidor a Rust: fase 1e-1

No cambia el juego. Crate nuevo `rust/cocora-sim`: `paso_jugador` mueve a un jugador a pie igual bit a bit que `stepPlayer` de `shared/physics/playerController.js`, en 10.000 pasos por mapa en el Valle, el Malecón, el Pueblo atómico y el Carguero ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1e-1»). Por cada 10.000 pasos tarda 20 ms en Rust frente a 45 ms en Node en el Valle, y 26 ms frente a 134 ms en el Malecón. Los vehículos y la Luna del Río quedan para la 1e-2.

- Suelo, aire, salto, agacharse, cuerpo a tierra, plancha, deslizarse, nadar y salir trepando del río, saltar obstáculos y contenedores, cobertura, caída libre y paracaídas, abatido, arma emplazada, curación y escudo.
- Las consultas al mapa (`collision.js`, `vault.js`, `cover.js`) pasan por un trait que implementan los cuatro mapas, sin Rapier.
- Un recorrido con semilla (`tools/rust/recorridoSim.mjs` y su copia `recorrido.rs`) prueba el paso; también como WASM (`sim_huella`).

Archivos: `rust/cocora-sim/` (nuevo), cambios menores en `rust/cocora-map/src/escenarios/{mod,pueblo,carguero}.rs` y `malecon/unido/{suelo,secciones}.rs`, `rust/cocora-wasm/`, `tools/rust/{hornearSim,huellaSim,vectoresSim,recorridoSim}.mjs` (nuevos), `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 44. Gesto de las manos al saltar, también después de salir del río

Tras salir trepando del río del Malecón una vez, en primera persona ya no se veía el gesto de las manos al saltar barandas, rejas o capós. `stepPlayer` crea `climbedOutOfWater`, `diveStarted` y `diveLanded` a medio camino y `resetStepEvents` no los borra, así que el cliente, que reutiliza su objeto de eventos, los veía en true para siempre. Ahora el controlador los pone en false antes de cada paso (`clearStickyStepEvents`). `shared/` no cambia, porque el puerto de Rust copia ese reinicio bit a bit.

Archivos: `client/js/player/controller.js` y `test/eventosPegados.test.js` (nueva). Prueba: `eventosPegados`.

## 45. Migración del servidor a Rust: fase 1e-2

No cambia el juego. `rust/cocora-sim` completa `stepPlayer`: vehículos (con el helicóptero), saltar por encima del capó de un carro y el pasajero de la Luna del Río dan lo mismo bit a bit que `shared/` en los cuatro mapas jugables ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1e-2»). Por cada 10.000 pasos de conducción tarda 22 ms en Rust frente a 41 ms en Node en el Valle, y 99 ms frente a 198 ms en el Malecón.

- `stepVehicle` y `stepHelicopter` (`vehicleController.js`, `helicopterController.js`, `bodyPush.js`), con los 18 tipos de `VEHICLE_TYPES` horneados.
- En `stepPlayer`: el conductor mueve el vehículo y cada ocupante queda en su asiento; `findVaultableVehicle`; y `stepFerrisRider` dentro de la cabina, sin cobertura.
- Un recorrido con semilla (`tools/rust/recorridoVehiculos.mjs` y su copia `recorrido_vehiculos.rs`) prueba los dos; también como WASM (`sim_vehiculos_huella`).
- Los eventos del jugador en Rust ganaron `vehicle`, así que cambiaron las huellas del recorrido a pie de la 1e-1.

Archivos: `rust/cocora-sim/src/{vehiculo,helicoptero,carroceria,rueda,recorrido_vehiculos}.rs` (nuevos), `jugador.rs`, `salto.rs`, `estado.rs`, `mapa.rs` y `recorrido.rs`; `rust/cocora-map/src/malecon/unido/mapa.rs` (`giro_corredor_rueda`), `rust/cocora-wasm/`, `tools/rust/recorridoVehiculos.mjs` (nueva) y `{hornearSim,huellaSim,vectoresSim}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 46. Migración del servidor a Rust: fase 1f-1

Sin parámetro en la URL el jugador predice como antes, en JS. Con `?simwasm` predice y re-simula su movimiento con el núcleo de Rust compilado a WASM; con `?simwasm=sombra` predice en JS y compara cada paso con el WASM. Pide `npm run wasm`; sin él, sale un aviso en la consola y sigue en JS ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1f-1»). Medido en calidad baja: los mismos FPS (topados por la pantalla), no más correcciones que en JS en el Valle y el Malecón (contadas antes de acotar `syncMap`; después no se contaron) y 0 diferencias en sombra en el Valle y el Malecón. Las medidas del Valle y parte de la sombra son de antes de acotar `syncMap` al radio del jugador y no se repitieron.

Lo que sí cambia para todos: Chrome y Node daban otros bits en `Math.exp`, `tan`, `atan`, `asin` y otras, así que la predicción del navegador se apartaba del servidor. `shared/` usa ahora `dexp`, `dtan`, `dasin` y `dacos` de `detMath.js`, y ESLint prohíbe esas `Math.*` en `shared/`.

- Puente y simulador en Rust (`cocora-sim/src/puente.rs` y `cliente.rs`, envuelto en `cocora-wasm/src/cliente.rs`).
- `client/js/net/wasmSim.js`: el paso del WASM con la firma de `stepPlayer`; copia al WASM solo los colisionadores que cambian cerca del jugador y, si algo no se puede representar o el WASM falla, da el paso en JS. También copia los tramos caídos de los puentes del Valle (`br.broken`, que quita el tablero): sin eso el WASM seguía pisando el puente entero.
- `resimulateFromServer` gana la opción `paso`. Con `?debug`, `__cocoro.simWasm()` muestra las cuentas y las correcciones.

Archivos: `client/js/net/{wasmSim.js (nuevo),prediction.js}`, `client/js/player/controller.js`, `client/js/main.js`, `shared/detMath.js`, los módulos de `shared/` que usaban esas `Math.*` (`math.js`, `grenade.js`, `ballistics.js`, `javelinLock.js`, `sights.js`, `vehicleWeapons.js`, `map/maleconSouthLayout.js` y `physics/`), `eslint.config.js`, `rust/{cocora-math,cocora-map,cocora-sim,cocora-wasm}`, `tools/rust/{vectoresMath,recorridoSim,recorridoVehiculos}.mjs`, `test/{wasmSim (nueva),detMath,cocoraWasm,eventosPegados}.test.js` y `.github/workflows/rust.yml`. Pruebas: `wasmSim`, `cocoraWasm`, `detMath` y `cargo test --manifest-path rust/Cargo.toml`.

## 47. Migración del servidor a Rust: cierre del código de la fase 1

Sin parámetro en la URL el juego es el de siempre. Con `?protowasm` las tablas binarias del `world_tick` se leen con Rust (`?protowasm=sombra` lee con los dos y compara); no da FPS y queda apagado. Con `?simwasm` o `?protowasm`, al acabar o salir de una partida el navegador manda un resumen (línea `MEDIDA` en `logs/`). `npm run repetir:rust` repite una partida grabada en el WASM y, con `--nativo`, también en Rust nativo. `npm run informes` lee las líneas `MEDIDA` y dice si pasan Predicción, Correcciones y FPS. La fase 1 sigue abierta hasta la sesión en la LAN ([docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md)); criterios en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Cierre de la fase 1».

- El jugador puede echarse cuerpo a tierra desde el principio: el controlador del cliente no iniciaba `proneLockTimer`.
- Crate `cocora-proto`, sin dependencias.
- ESLint prohíbe también `asinh`, `acosh` y `atanh` en `shared/`.
- En `shared/` solo cambia `snapshotCodec.js` (opción `unpack`); en `server/`, `clientErrors.js` (clase `medida`).

Archivos: `rust/cocora-proto/` (nuevo), `rust/cocora-sim/src/{bitacora.rs,bin/}` (nuevos), `rust/cocora-wasm/`, `tools/replay/{replayWithRust,readReports,simLog,mapHash,stepSpy,stepSpyLoader}.mjs` (nuevos) y `replayMatch.mjs`, `tools/rust/{hornearProto,huellaProto,vectoresProto}.mjs` (nuevos), `client/js/net/{wasmProto,wasmReport}.js` (nuevos), `network.js`, `pingMeter.js`, `prediction.js` y `wasmSim.js`, `client/js/{main.js,core/errorLog.js,player/controller.js}`, `shared/snapshotCodec.js`, `server/clientErrors.js`, `package.json`, `eslint.config.js` y `.github/workflows/rust.yml`. Pruebas: `replayRust`, `readReports`, `wasmProto`, `wasmReport`, `wasmSim`, `cocoraWasm`, `clientErrors`, `simTiempoReal` y `cargo test --manifest-path rust/Cargo.toml`.

## 48. Bots que se quedaban quietos en el Malecón

Muchos bots se quedaban quietos, daban vueltas en un sitio o terminaban en el río, con la malla de navegación lista o sin ella (los primeros ~34 s). Eran varias causas distintas, todas en la IA (`shared/` no cambia):

- **Aterrizaje:** ya no caen en el agua, en un puente sobre ella ni en un recinto cerrado del que no se sale andando o cuesta salir (el pabellón de cristal). Lo decide `isEnclosed`, que explora con la física del bot.
- **Botín:** en todos los mapas, no van por un arma pesada si ya llevan otra de su grupo («un arma por grupo»), y desisten de lo que no alcanzan en vez de rondarlo (3 s sin acercarse, 8 s con malla; `botLoot.js`). Al desistir se alejan un rato. Lo mismo al ir a pie hacia un carro.
- **Borde de un puente:** el que queda por fuera de la baranda vuelve al tablero (`bridgeRimExit`).
- **Al volante:** si el carro no sale de 8 m en 6 s, se bajan; en el Malecón frenan antes del río y de los caños.

Medido con partidas simuladas de 40 s con 6 bots. Sin malla falla 1 de 350 (un bot que va y viene por la orilla de un caño); antes, 28 de 40. Con malla, 0 de 42; antes, 33 de 42.

Archivos: `server/room/{botLoot.js (nuevo),bots.js,botTactics.js}` y `test/botsMalecon.test.js`, que ahora dice la semilla cuando falla. Prueba: `botsMalecon`.

## 49. Sitios del Malecón de los que no se podía salir

Quien caía en paracaídas dentro del pabellón de cristal (Norte) o de la cancha de fútbol de la plaza del Malecón quedaba encerrado: ninguno de los dos modelos tiene puerta, el techo del pabellón se atraviesa y la reja de la cancha es muy alta para treparla. Pasaba también en otros tres sitios.

- **Pabellón:** puerta de 2 m en el vidrio del lado del río, bajo el letrero, con su marco. El muro de atrás, que se ve macizo, ya no es hueco por dentro.
- **Piso del pabellón:** la losa se dibujaba 26 cm más alta que el suelo y los pies se hundían en ella. Ahora se pisa a la altura a la que se ve (`PAVILION_SLAB`) y se sube como un escalón al entrar. Es parte del pabellón: si lo derriban, se va con él. El botín que cae adentro queda encima.
- **Cancha:** portón de 3,4 m en la reja del lado de la avenida, entre dos postes del modelo.
- **Esquina con el restaurante vecino:** la caja de choque de `destructible_restaurant_01` se metía en el pabellón y atrapaba a quien cayera ahí. Se recorta por el borde de su plataforma (`DESTRUCTIBLE_MIN_CX` en `maleconMap.js`) y queda un callejón de 2 m por el que se pasa.
- **Cabaña del bosque:** la puerta se veía de 1,2 m, pero los postes de las paredes (que no giran con ellas) se metían en el hueco y solo dejaban medio metro. Ahora paran antes del marco (`CABIN_POST` en `maleconSouthLayout.js`) y se pasa por todo el ancho que se ve. Su techo se sigue atravesando.
- **Planta química:** se ve cerrada y con techo, pero chocaban solo las paredes. Ahora va maciza (`solidRectStrips`): quien cae encima queda en el techo y se baja andando.

Las medidas de la puerta, de la losa y del portón están en `shared/map/maleconOpenings.js`; el cliente recorta con ellos la malla del GLB al cargar el sector. El cambio está también en Rust, con sus datos y vectores regenerados: las grabaciones del Malecón hechas antes ya no se repiten igual, porque el mapa es otro.

Archivos: `shared/map/{maleconOpenings.js (nuevo),ferrisRide.js,maleconMap.js,maleconSouthLayout.js,maleconExtraColliders.data.js}`, `client/js/world/{maleconOpenings.js (nuevo),maleconLoader.js}`, `tools/maleconExtraColliders.mjs`, `rust/cocora-map/` (`malecon/{sector,atracciones}.rs`, `malecon/sur/{ciudad,industria}.rs`, `datos/` y vectores), vectores de `rust/cocora-sim/` y `test/maleconEntradas.test.js` (nuevo). Prueba: `maleconEntradas`.

## 50. Unión con `main`: armas nuevas con la sala repetible y Rust al día

Trae a la rama la balística, las armas nuevas y Carrera de armas de `main` (hasta `7fb9b04`), sin cambiar sus reglas.

- **Sala repetible:** el código nuevo usa el reloj y el azar de la sala (`this.now()`, `this.random()`), así que una partida grabada se repite igual. `roomClock` y `roomRandom` lo vigilan.
- **Mensajes:** `SET_GUN_GAME_CONFIG` y `TEST_FIELD_CMD` van en `server/roomInputs.js`, como los demás. `validation` falla si un mensaje de `C2S` no llega a la sala.
- **Matemáticas:** `fireModes.js`, `spread.js` y `flatMap.js` usan `detMath.js`.
- **Rust:** sin vehículos militares ni Black Hawk, con las casas más anchas y sin las columnas de torreta. El campo de pruebas no se porta: con `?simwasm`, allí predice JavaScript.
- **Grabaciones anteriores:** ya no se repiten igual, porque cambiaron las armas y el daño.
- **Numeración:** las secciones 19 a 36 de esta rama pasaron a ser 32 a 49, porque `main` ya usaba esos números.

## 51. Migración del servidor a Rust: fase 2a

No cambia el juego. Las grabaciones guardan más estado y dos pruebas dicen que Socket.IO y Recast funcionan en Rust. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2a».

- **Grabaciones, versión 2:** el resumen de cada tick incluye munición, puertas, vidrios, contenedores, balas, proyectiles, zonas y marcador. Las de antes no se aceptan: la sesión en la LAN se graba con este código. `npm run repetir -- <archivo> --traza <tick>` escribe el estado completo de un tick.
- **Socket.IO en Rust:** el cliente de hoy se conecta sin cambios a `rust/cocora-server`, que por ahora es solo la prueba.
- **Recast en Rust:** malla, rutas y multitud de bots iguales bit a bit en los cuatro mapas (`rust/cocora-recast-paridad`). Trae copiado el C++ de Recast (852 KB, licencia zlib).
- **Sin comprobar:** los dos crates en Linux, hasta que corra el CI.

Archivos: `server/recording/{matchRecorder,stateDigest}.js`, `tools/replay/{replayMatch,replayWithRust}.mjs`, `tools/rust/{escenaRecast,pruebaSocket}.mjs` (nuevos), `rust/cocora-server/` y `rust/cocora-recast-paridad/` (nuevos), `rust/Cargo.{toml,lock}`, `.gitignore` y `.github/workflows/rust.yml`. Pruebas: `stateDigest` y `rustSocket` (nuevas), `replayMatch`, `replayRust` y `cargo test --manifest-path rust/Cargo.toml`.

## 52. Migración del servidor a Rust: fase 2b

No cambia el juego. Las reglas de combate, el inventario y los modos de `shared/` ya tienen puerto en Rust, igual bit a bit al de Node, para la sala que viene en la 2c. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2b».

- **`rust/cocora-rules`:** armas, disparo, balas, impactos, chaleco, escudo, granadas, cohetes, explosivos colocados, inventario, cajas, recarga, Equipos, Resurgimiento y revivir.
- **`rust/cocora-rayos`:** los rayos contra el mapa en Pueblo atómico y Carguero, con puertas, vidrios y contenedores.
- **Para quien cambie una regla en `shared/`:** ahora hay que cambiarla también en Rust, o falla el CI (fila «Reglas de combate en Rust» de `CLAUDE.md`).

Archivos: `rust/cocora-rules/` y `rust/cocora-rayos/` (nuevos), `rust/cocora-sim/src/cobertura.rs`, `tools/rust/{hornearReglas,vectoresReglas}.mjs` (nuevos), `rust/Cargo.{toml,lock}`, `.gitignore` y `.github/workflows/rust.yml`. Prueba: `cargo test --manifest-path rust/Cargo.toml`.

## 53. Migración del servidor a Rust: fase 2c

El juego sigue en Node y no cambia para quien juega. Una sala en Rust juega Resurgimiento sin bots ni red y repite grabaciones de Node con el mismo estado y los mismos avisos en cada tick, en Pueblo atómico y Carguero. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2c».

- **`rust/cocora-sala`:** la sala y el binario `repetir`, que compara una grabación y dice el primer tick distinto.
- **Servidor de Node:** `server/` usa el seno, el coseno, `atan2` y `asin` de `shared/detMath.js`. Cambia el último bit de algunos números; en el juego no se nota.
- **Grabaciones, versión 3:** también cuentan las peticiones de azar. Las de antes no se aceptan.
- **Para quien cambie `server/room/`, `server/gameRoom.js` o `server/roomInputs.js`:** si toca algo del Resurgimiento a pie, hay que cambiarlo también en Rust, o falla el CI (fila «Sala en Rust» de `CLAUDE.md`).
- **Dos errores encontrados en Node, sin corregir:** `containers_destroyed` revela a todos lo que traen los regalos cerrados de la pila, y pedir una recarga justo cuando termina la anterior la empieza de nuevo.
- **Vector `nivelar.txt` del Valle al día:** seguía con las casas de antes de ensancharlas. Rust da lo mismo que Node con el nuevo.
- **Sin comprobar:** Linux, hasta que corra el CI.

Archivos: `rust/cocora-sala/` (nuevo), `rust/cocora-map/src/escenarios/`, `rust/cocora-sim/`, `server/gameRoom.js`, `server/room/*.js`, `server/nav/*.js`, `server/recording/*.js`, `tools/replay/*.mjs`, `eslint.config.js`, `test/helpers/{scriptedMatch,resurgenceScripts,salaRust}.mjs` y `.github/workflows/rust.yml`. Pruebas: `salaRust` y `salaRustPartidas` (nuevas), `stateDigest`, `replayMatch` y `replayRust`.

## 54. Migración del servidor a Rust: fase 2d

El juego sigue en Node y no cambia para quien juega. La sala de Rust ya juega con bots a pie: repite partidas de Resurgimiento con relleno, en Pueblo atómico y Carguero, con el mismo estado y los mismos avisos en cada tick. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2d».

- **`rust/cocora-bots`:** la malla, las rutas y la multitud de los bots. El C++ de Recast se mudó aquí desde `cocora-recast-paridad`.
- **`rust/cocora-sala`:** lo que decide cada bot (andar, buscar botín, ver, disparar, cubrirse, curarse y esquivar explosivos).
- **Servidor de Node:** solo cambia `--traza`, que ahora muestra la memoria de cada bot. Las grabaciones siguen en la versión 3.
- **Para quien cambie los bots o `server/nav/`:** si toca algo que corre en Resurgimiento, hay que cambiarlo también en Rust, o falla el CI (filas «Sala en Rust» y «Navegación de los bots en Rust» de `CLAUDE.md`).
- **Sin comprobar:** Linux, hasta que corra el CI.

Archivos: `rust/cocora-bots/` (nuevo), `rust/cocora-sala/src/bots*.rs`, `rust/cocora-recast-paridad/`, `tools/rust/vectoresNav.mjs`, `server/recording/stateDigest.js`, `test/helpers/{botScripts,resurgenceScripts}.mjs` y `.github/workflows/rust.yml`. Pruebas: `salaRustBots` y `salaRustBotsPartidas` (nuevas), `stateDigest` y `replayMatch`.

## 55. Migración del servidor a Rust: fase 2e

El juego sigue en Node y no cambia para quien juega. Ahora hay un segundo servidor, en Rust, que abre el juego en el navegador y juega Resurgimiento con bots en Pueblo atómico y Carguero, con el cliente de hoy. Es de prueba: escucha en el puerto 3001 y solo en este equipo. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2e».

- **`rust/cocora-server`:** conexiones, reconexión, límites y limpieza de mensajes, archivos del juego y el hilo que corre la partida.
- **`rust/cocora-sala` y `rust/cocora-proto`:** arman el `world_tick`, `self_state`, `lobby_state` y `game_started`, y graban.
- **Cuesta menos que Node** con cuatro clientes y cuatro bots: 0,3–0,4 ms por tick contra 1,2–1,4 ms.
- **Grabaciones, versión 4:** cada tick dice si mandó instantánea. Las de antes no se aceptan. Es lo único que cambia en `server/`.
- **Prueba e2e:** `E2E_MODO=resurgimiento` la juega en ese modo y `E2E_SERVIDOR=rust`, contra Rust.
- **Para quien cambie la red (`server/connections.js`, `validation.js`, `staticFiles.js`, el ritmo de los ticks o el códec):** hay que cambiarlo también en Rust, o falla el CI (fila «Red en Rust» de `CLAUDE.md`).
- **Encontrado en Node, sin corregir:** `player_interact_attraction` y `set_time_of_day` no tienen límite de frecuencia.
- **Sin comprobar:** Linux, hasta que corra el CI, y personas de verdad.

Archivos: `rust/cocora-server/`, `rust/cocora-sala/src/{codificador,instantanea,grabacion,vestibulo}.rs`, `rust/cocora-proto/src/escribir.rs`, `server/recording/`, `tools/replay/replayMatch.mjs`, `tools/rust/{vectoresLimpieza,vectoresProto,medirServidor,pruebaSocket}.mjs`, `test/helpers/{servidorRust,jugadorAutomatico}.mjs`, `test/e2e/lanMultiplayer.spec.js`, `eslint.config.js` y `.github/workflows/rust.yml`. Pruebas: `rustServidor`, `rustServidorHttp` y `rustServidorPartidas` (nuevas), `rustSocket`, `salaRust*` y `replayMatch`.

## 56. Migración del servidor a Rust: fase 2f (código)

El servidor de Rust queda listo para jugar Resurgimiento con personas en la red local. `npm start` sigue siendo Node. Falta la sesión, que cierra las fases 1 y 2: [docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md). Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 2f».

- **Registro en `logs/`:** el servidor de Rust escribe en el mismo archivo que Node y con el mismo formato, y `npm run informes` lee los dos.
- **Direcciones de la red** en la consola, con los adaptadores de verdad primero, y al cerrar una línea `[ticks]` con el más largo.
- **Sala llena:** con 24 personas, 1,4 ms por tick en el Pueblo y 1,8 en el Carguero (Node, 2,7 y 3,4), y con la mitad de la gente en una red mala los demás no pierden ticks.
- **Una hora seguida:** 12 partidas con gente que entra, sale y se cae; la memoria creció 2,2 MB y la grabación se repite igual en Node y en Rust.
- **Herramientas nuevas:** `tools/rust/cargaServidor.mjs` (una hora de partidas seguidas) y `tools/rust/redMala.mjs` (retardo y pausas), y opciones nuevas en `medirServidor.mjs`.
- **`npm run informes`** muestra también el ping y un resumen por mapa.
- **La guía de la sesión** usa los dos servidores: partidas 1 y 2 en Node, y 3, 4 y 5 en Rust.
- **No se tocó** `client/`, `server/` ni `shared/`.

Archivos: `rust/cocora-server/src/{registro,red_local,web,main,opciones,limpieza,conexiones,ritmo}.rs`, `rust/cocora-sala/src/grabacion.rs`, `tools/rust/{cargaServidor,redMala,medirServidor,pruebaSocket}.mjs`, `tools/replay/readReports.mjs` y `.github/workflows/rust.yml`. Pruebas: `rustServidorRegistro` (nueva) y `readReports`.

## 57. Migración del servidor a Rust: fase 3a

El juego sigue en Node y no cambia para quien juega. El servidor de prueba en Rust ya juega también Battle Royale, en Pueblo atómico y Carguero, igual que Node en cada tick. Detalle y reparto de la fase 3 en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3a».

- **`rust/cocora-sala`:** la zona que se cierra, las bajas con su caja, quien mira, el final, los drones y los bots sin bandos.
- **`rust/cocora-server`:** acepta Battle Royale en los dos escenarios y rechaza lo demás con un aviso en el chat.
- **Grabaciones versión 5:** guardan también vehículos, fauna, drones, avión, paquetes, casas y puentes. Las anteriores ya no se pueden repetir.
- **Más liviano:** con 24 personas y 8 bots en el Carguero, 1,2 ms por tick y 25 MB (Node, 2,3 ms y 413 MB).
- **`medirServidor.mjs --modo royale`** mide ese modo.
- **Para quien cambie la zona, los drones o el Battle Royale en `server/room/`:** hay que cambiarlo también en Rust, o falla el CI (fila «Sala en Rust» de `CLAUDE.md`).
- **De `server/` solo cambió la grabación.** No se tocó `client/` ni `shared/`.

Archivos: `rust/cocora-sala/src/{royale,tormenta,drones}.rs` y `rust/cocora-rules/src/dron.rs` (nuevos), el resto de `rust/cocora-sala/src/`, `rust/cocora-server/src/{conexiones,main}.rs`, `server/recording/`, `tools/rust/{hornearProto,hornearReglas,vectoresReglas,medirServidor}.mjs`, `test/helpers/{royaleScripts,resurgenceScripts,jugadorAutomatico,salaRust}.mjs` y `.github/workflows/rust.yml`. Pruebas: `salaRustRoyale` y `salaRustRoyalePartidas` (nuevas), `rustServidor`, `rustServidorPartidas` y `stateDigest`.

## 58. Migración del servidor a Rust: fase 3b

El juego sigue en Node y no cambia para quien juega. La sala de Rust ya juega un Battle Royale completo en el Valle del Cocora, entre personas y a pie, igual que Node en cada tick. El servidor de prueba en Rust todavía no ofrece ese mapa: lo hará al terminar la 3d, con vehículos y bots. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3b».

- **`rust/cocora-sala`:** avión y paracaídas, botín y regalos del árbol, río, casas y puentes que se rompen, animales, paquetes aéreos y vehículos sin conductor.
- **`rust/cocora-rayos`:** las mallas de choque de las 9 edificaciones del Valle, horneadas con `tools/rust/hornearMallas.mjs`.
- **Para quien cambie el Valle en `server/room/`, o el `.glb` de un puente o un evento:** hay que llevarlo también a Rust, o falla el CI (filas «Sala en Rust» y «Estructuras del Valle» de `CLAUDE.md`).
- **Error encontrado en Node, sin corregir:** si el juego de alguien se congela en el aire, la zona no empieza para nadie (ver Pendientes).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-sala/src/{avion,casas,puentes,fauna,paquetes,vehiculos}.rs`, `rust/cocora-rayos/src/mallas.rs` con `datos/edificaciones.bin`, `rust/cocora-rules/src/fauna.rs`, `tools/rust/hornearMallas.mjs` y `test/helpers/valleScripts.mjs`. Pruebas: `salaRustValle` y `salaRustVallePartidas`, y en Rust `valle_paridad` y `derrumbe_paridad`.

## 59. Migración del servidor a Rust: fase 3c

El juego sigue en Node y no cambia para quien juega. En la sala de Rust las personas ya usan los vehículos del Valle del Cocora (Hummer, moto, bicicleta y helicóptero), igual que Node en cada tick. El servidor de prueba en Rust todavía no ofrece ese mapa: faltan los bots (3d). Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3c».

- **`rust/cocora-sala`:** subir, bajar y cambiar de puesto; conducir, chocar y atropellar; disparar desde el asiento; la protección de la carrocería, y saltar del helicóptero en el aire.
- **`rust/cocora-sim`:** los ángulos de tiro de cada puesto y por dónde se baja la gente.
- **Para quien cambie `server/room/vehicles.js` o los asientos de `shared/vehicles.js`:** hay que llevarlo también a Rust, o falla el CI (filas «Sala en Rust» y «Movimiento en Rust» de `CLAUDE.md`).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-sala/src/ocupantes.rs`, `rust/cocora-sim/src/asientos.rs` y `test/helpers/vehiculoScripts.mjs`. Prueba: `salaRustVehiculos`; `azarValle` ahora también conduce.

## 60. Migración del servidor a Rust: fase 3d

El juego sigue en Node y no cambia para quien juega. El servidor de prueba en Rust ya ofrece el Battle Royale del Valle del Cocora, con vehículos y bots que saltan del avión, pelean, cruzan el río y conducen igual que en Node en cada tick. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3d».

- **`rust/cocora-bots`:** la malla del Valle.
- **`rust/cocora-sala`:** los bots en el avión, en el río y al volante.
- **`rust/cocora-server`:** acepta el Valle, y arma el mapa en otro hilo para que empezar la partida no congele el juego. Con 24 clientes automáticos, el tick dura la mitad que en Node.
- **Para quien cambie los bots en `server/room/` o la malla en `server/nav/`:** hay que llevarlo también a Rust, o falla el CI (filas «Sala en Rust» y «Navegación de los bots en Rust» de `CLAUDE.md`).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-sala/src/{bots_aire,bots_conducir}.rs` y `test/helpers/botValleScripts.mjs`. Pruebas: `salaRustBotsValle`, `salaRustBotsVallePartidas` y `salaRustBotsValleAzar` (nuevas), `rustServidor` y `rustServidorPartidas`.

## 61. Migración del servidor a Rust: fase 3e

El juego sigue en Node y no cambia para quien juega. El servidor de prueba en Rust ya ofrece el Battle Royale del Gran Malecón, con vehículos, bots, río y atracciones, igual que en Node en cada tick. Con esto juega Battle Royale en los cuatro mapas. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3e».

- **`rust/cocora-sala`:** árboles, quioscos y pabellón que se rompen, la fruta, la Luna del Río, el carrusel y el puente levadizo; el rescate de quien se ahoga, y los bots que esquivan el agua y salen de ella.
- **`rust/cocora-bots`:** la malla del Malecón.
- **Corregido en Rust:** la altura de un vehículo, un puente roto o una casa rota podía llegar 1 mm o 1 cm distinta de la de Node, según el redondeo. Venía de las fases 3b y 3c.
- **Errores encontrados en Node, sin corregir:** cuatro del Malecón (ver Pendientes).
- **Para quien cambie el Malecón o los bots en `server/room/`:** hay que llevarlo también a Rust, o falla el CI (fila «Sala en Rust» de `CLAUDE.md`).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-sala/src/{malecon,atracciones,bots_agua}.rs`, `rust/cocora-map/src/malecon/unido/partida.rs`, `test/helpers/maleconScripts.mjs` y `botMaleconScripts.mjs`. Pruebas: `salaRustMalecon`, `salaRustBotsMalecon` y `salaRustMaleconPartidas`.

## 62. Migración del servidor a Rust: fase 3f

El juego sigue en Node y no cambia para quien juega. El servidor de prueba en Rust ya ofrece Equipos, Carrera de armas y Práctica, iguales a los de Node en cada tick. Con esto juega todos los modos en sus mapas, menos el campo de pruebas, que se queda solo en Node: quien lo pida en Rust recibe el aviso en el chat. Detalle en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3f».

- **Equipos:** bases, rondas, zona, abatidos que se arrastran y se reviven, y los bots que levantan a los suyos.
- **Carrera de armas:** los niveles, la baja final con el machete y la clasificación.
- **Práctica:** los muñecos, la munición sin fin y la consola (`carro`, `ir`).
- **Errores encontrados en Node, sin corregir:** dos, uno de Equipos en el Malecón y otro de la consola de Práctica (ver Pendientes).
- **`tools/rust/medirServidor.mjs`** mide también estos modos (`--modo equipos`, `carrera` o `practica`).
- **Para quien cambie uno de estos modos en `server/room/`:** hay que llevarlo también a Rust, o falla el CI (fila «Sala en Rust» de `CLAUDE.md`).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-sala/src/{bases,rondas,abatidos,bots_equipo,carrera,practica}.rs`, `tools/rust/vectoresEquipos.mjs` y, en `test/helpers/`, `teamScripts.mjs`, `teamBotScripts.mjs`, `gunGameScripts.mjs`, `practiceScripts.mjs` y `modosScripts.mjs`. Pruebas: `salaRustEquipos`, `salaRustEquiposMapas`, `salaRustEquiposBots`, `salaRustCarrera`, `salaRustPractica`, `salaRustModosPartidas` y `salaRustModosAzar`.

## 63. Migración del servidor a Rust: fase 3g (código)

El juego sigue en Node y no cambia para quien juega. El servidor de prueba en Rust ya tiene lo que le faltaba por fuera de la partida, y aguantó 30 personas con bots y una red con pérdidas. Falta la sesión con personas, que cierra las fases 1, 2 y 3: [docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md). Detalle y medidas en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 3g».

- **Panel `/admin`** con `ADMIN_PASSWORD`, igual al de Node: quién está conectado, las direcciones, la configuración y el registro en vivo.
- **La segunda visita es corta:** los módulos llevan su versión en la dirección y el navegador los guarda un año, como en Node.
- **Teléfonos y otros equipos** reciben los archivos comprimidos, y con `?perf` sus FPS salen en la consola del servidor.
- **`TRUST_PROXY=1`** para cuando haya un proxy o túnel delante.
- **Herramientas:** `medirServidor.mjs` mide con paquetes perdidos (`--perdida 3`) y hasta 30 personas; `cargaServidor.mjs` da vueltas por los cinco modos y los cuatro mapas.
- **La guía de la sesión** tiene cuatro partidas más, para la fase 3.
- **Dependencias nuevas** de `cocora-server`: `brotli`, `regex`, `tokio-util`, `ureq`, `memory-stats` y `flate2` (que ya usaban otras crates).
- **No se tocó `client/`, `server/` ni `shared/`.**

Archivos nuevos: `rust/cocora-server/src/{pagina,comprimidos,admin,consola,informe}.rs`. Pruebas: `rustServidorAdmin` y `redMala` (nuevas), `rustServidorHttp` y `rustServidorRegistro`.

## 64. Migración del servidor a Rust: fase 4 (código)

El estado del mundo y los pasos del jugador pueden ir por UDP, para que un paquete perdido en el Wi-Fi no detenga el juego. Viene apagado y el juego sigue en Node, sin cambios para quien juega. Falta la sesión con personas, que cierra las fases 1 a 4: [docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md). Detalle y medidas en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 4».

- **`COCORA_CANAL=1`** en el servidor de Rust ofrece el canal, en el mismo número de puerto que la web. Si el UDP está cerrado, o con `?sincanal` en la dirección, se juega por WebSocket como siempre.
- **Es un canal de datos de WebRTC,** no WebTransport: el navegador no da WebTransport en páginas `http://`.
- **Los eventos y los fotogramas clave siguen por el WebSocket.** Si el canal tropieza tres veces en 30 segundos, el servidor lo deja y esa conexión sigue por WebSocket.
- **El informe `MEDIDA`** se manda antes de cortar la conexión al cerrar la página: si no, decía `ws` aunque se hubiera jugado por UDP.
- **El ping** se mide por el camino que se esté usando. El informe `MEDIDA` trae `transporte` y `cambiosTransporte`, y `npm run informes` separa cada mapa por camino.
- **Herramientas:** `medirCanal.mjs` compara los dos caminos con pérdidas; `redMalaUdp.mjs` es la red que pierde datagramas.
- **La guía de la sesión** tiene dos partidas más, para la fase 4.
- **Dependencia nueva** de `cocora-server`: `str0m`.
- **`server/` no cambió.**

Archivos nuevos: `rust/cocora-server/src/{canal,paquete,entregas}.rs`, `client/js/net/{channelPackets,rtcChannel,worldChannel}.js` y `tools/rust/{medirCanal,redMalaUdp,vectoresCanal}.mjs`. Pruebas nuevas: `rustCanal`, `channelPackets`, `worldChannel` y `redMalaUdp`.

## 65. Migración del servidor a Rust: fase 5a

El servidor de Rust ya hace todo lo que hace el de Node, y el programa de escritorio para alojar partidas lo usa por dentro. `npm start` sigue en Node: cambiarlo espera la sesión con personas ([docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md)). Detalle y medidas en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 5a».

- **Campo de pruebas en Rust,** igual al de Node en cada tick, con toda su consola.
- **`npm run start:rust`** compila si hace falta y arranca (hoy es `npm start`: sección 66).
- **El `.env`** se lee igual en los dos servidores.
- **Programa de escritorio (`npm run servidor`):** mismo panel, con el servidor de Rust. El registro de errores y las grabaciones quedan en la carpeta de datos del programa. Al cerrarlo a mitad de partida, la grabación queda completa.
- La primera vez que se abra a la red, Windows preguntará por `cocora-server`. (Ya no se empaqueta: sección 68.)
- **CI:** las pruebas del servidor de Rust corren también en Windows.
- **`server/`, `client/` y `shared/` no cambiaron.**

Archivos nuevos: `rust/cocora-map/src/plano.rs`, `rust/cocora-sala/src/campo.rs`, `rust/cocora-server/src/{entorno,estado}.rs`, `desktop/server/serverProcess.js`, `tools/rust/{arrancar,vectoresEntorno,vectoresPlano}.mjs` y `test/helpers/campoScripts.mjs`. Pruebas nuevas: `salaRustCampo`, `rustServidorEntorno`, `serverProcess` y `arrancarRust`.

## 66. Migración del servidor a Rust: fase 5b

**`npm start` ya es el servidor de Rust,** en el puerto 3000 y abierto a la red, como el de Node. Pide [Rust](https://rustup.rs) instalado. El cambio se hizo sin haber jugado antes la sesión con personas que pedía el plan. Qué falta por probar con gente: [docs/CORTE_RUST.md](docs/CORTE_RUST.md).

- **`npm run dev`** compila y reinicia el servidor cuando cambia el código de `rust/`.
- **`npm run start:rust` ya no existe:** es `npm start`.
- **`cocora-server` sin `HOST` se abre a la red** (antes, solo este equipo). Las pruebas y las herramientas piden `127.0.0.1`.
- **El canal UDP sigue apagado** hasta comparar las partidas 11 y 12 de la guía; se prende con `COCORA_CANAL=1`.
- **`server/`, `client/` y `shared/` no cambiaron.**

- **Pruebas del canal UDP:** a veces fallaban porque Windows reserva cientos de puertos UDP seguidos y el servidor de la prueba arrancaba sin canal. Ahora buscan un puerto que sirva en TCP y en UDP. Al jugar no pasaba: el puerto es fijo.

Archivos nuevos: `docs/CORTE_RUST.md`, `tools/rust/vigilar.mjs` y las pruebas `vigilarFuentes` y `puertoCanal`.

## 67. Migración del servidor a Rust: fase 5c, sin el servidor de Node

**`server/` ya no está.** El único servidor es el de Rust. El último commit con el de Node es `dcc2217`. Se borró antes de la sesión con personas, por decisión de quien dirige el proyecto: lo que se ha jugado en Rust es con jugadores automáticos y uno o dos navegadores.

- **Ya no existen** `npm run start:node`, `dev:node`, `repetir:node` ni `repetir:rust`, ni las herramientas `aim_check.mjs` y `tick_bench.mjs`.
- **Una regla nueva de la partida** se escribe en `rust/cocora-sala`, con su prueba en `src/pruebas/`. Lo que el cliente también calcula (movimiento, mapas, armas) va en `shared/` y en Rust.
- **Pruebas:** se fueron 68 archivos enteros y 64 perdieron la parte que corría Node.
- **Paquetes de npm que salen:** `bufferutil` y `@recast-navigation/*`. `express` queda solo para una herramienta de capturas. Después de actualizar, corran `npm install`.
- **Corregido, se nota al jugar:** con «fuego amigo» activo, un vehículo ya no atropella a los compañeros del conductor; los aparta, como en Node.
- **Las reglas se comprueban sin Node:** 80 partidas suyas quedaron guardadas en `rust/cocora-sala/tests/data/partidas/`, y `cargo test -p cocora-sala` las repite tick a tick. También se guardaron las respuestas del panel de administración y del registro de errores (`test/fixtures/`).
- **Qué reemplazó a cada prueba que usaba `server/`:** [docs/EQUIVALENCIA_PRUEBAS.md](docs/EQUIVALENCIA_PRUEBAS.md).
- **`npm run repetir`** repite una grabación en Rust, también si quedó cortada.
- **`cocora-server --semilla <n>`** repite el azar de la sala.
- **Las herramientas de capturas y rendimiento** abren el servidor de Rust.
- **Movidos:** las páginas del panel, de `server/admin/` a `panel/`; `lanAddresses.js`, a `desktop/common/`.

Detalle: [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 5c».

## 68. Limpieza y orden del repositorio

No cambia nada en el juego.

- **Modelos por código:** los 7 `.js` que estaban sueltos en `Modelos 3D/` están en `client/js/models/`, y la fuente del letrero, en `client/assets/fonts/`. El servidor ya no sirve `Modelos 3D/`, que queda solo para las fuentes.
- **23 modelos `.glb` que nadie cargaba** salen de `client/assets/models/` (48 MB). `main` borró 35 en `b2ba16e`; de esos, 13 siguen aquí porque el catálogo de edificaciones de esta rama todavía los carga.
- **Prototipos ya portados** que salen de `Modelos 3D/`: `Animación v1`, `Animación v2` y `Armas v1`. `Aviones v1` se queda: tiene aeronaves sin portar.
- **Documentos:** las revisiones van en `docs/auditorias/` y lo de los personajes, en `docs/personajes/`. Se borraron 5 bitácoras de trabajos terminados.
- **Electron empaqueta solo el cliente:** salen `electron-builder.servidor.json`, `dist:servidor` y `dist:portable:servidor`, y `dist:win` ya no pide Rust. El servidor se corre con `npm start`; su panel de escritorio sigue con `npm run servidor`, desde el código.

Todo lo borrado está en git hasta el commit `c04844a`.

## 69. Las pruebas automáticas ya no encierran el mouse

Las pruebas abren el juego en un Chrome invisible que capturaba el mouse de verdad: el cursor del equipo quedaba en un recuadro de 1270×710 hasta que terminaban. Ahora, si el navegador es automatizado, la captura se simula (`client/js/core/simulatedPointerLock.js`, prueba `pointerLockSimulado`). Para los jugadores no cambia nada.

## Mensajes de red nuevos (`shared/protocol.js`)

- **Cliente → servidor:** `MAP_LOADING`, `MAP_READY`, `PLAYER_INTERACT_ATTRACTION`, `PICK_FRUIT`, `SET_TIME_OF_DAY`, `DEV_SPAWN_VEHICLE`, `DEV_TELEPORT`.
- **Servidor → cliente:** `MALECON_PROP_DESTROYED`, `MALECON_TREE_HIT`, `MALECON_TREE_FELLED`, `ATTRACTION_STATE`, `CONTAINERS_DESTROYED`, `FRUIT_STATE`, `TIME_OF_DAY_CHANGED`, `BULLET_IMPACT`.
- **Canal UDP:** `CHANNEL_READY`, `CHANNEL_OFFER` y `CHANNEL_ANSWER`.
- **Otros:** botón `COVER` y modos `vault_climb`, `vault_hood` y `vault_window` (`shared/config.js`).

Servidor y clientes deben tener la misma versión.

## Pendientes

Por decidir:

- Autor y permiso de uso del barco (`Mapas/Barco carguero _v1/`): el archivo no lo dice.
- Permiso de uso de los modelos de `Modelos 3D/Contenedores/`: los archivos no lo dicen. Confirmarlo antes de subirlos a GitHub y completar `client/assets/models/CREDITOS.md`.
- Cerca de 2 m del sector Norte que separa la boca del caño y su puente del resto del sector.

Por hacer:

- Sesión en la LAN ([docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md)) para cerrar las fases 1 a 4 de la migración a Rust (secciones 46, 47, 56, 63 y 64, y con ella empieza a llenarse [docs/CORTE_RUST.md](docs/CORTE_RUST.md); las grabaciones ya son versión 5). Antes de ella solo se probó con clientes automáticos: faltan personas de verdad, una sola partida de 15 minutos y el navegador con 7 personas.
- La zona no empieza si el juego de alguien se congela en el aire y deja de mandar mensajes: espera a que todos aterricen (`rust/cocora-sala/src/tormenta.rs`).
- Con `?simwasm`, un paso de cada subida a un vehículo lo da JavaScript: la copia del vehículo que usa la re-simulación (`_vehSnapRow` en `client/js/net/prediction.js`) empieza vacía, sin `wheelSpin`, y ese giro queda en NaN. No se nota en el juego.
- Un carro que pega contra el borde de la orilla del río del Malecón sale lanzado hasta 17 m hacia arriba (física del vehículo en `shared/`, con puerto en Rust).
- En el Malecón, a quien rescatan del río nunca le llega el aviso «Rescatado del Río Magdalena»: el servidor de Node lo mandaba por un campo que nadie asignaba, y `rust/cocora-sala/src/agua.rs` copia ese comportamiento.
- En el Malecón, quien no salta del avión cuando va hacia el norte cae a unos 2 m por fuera del muro del límite y no puede volver a entrar: `completePlaneExit` al final de la ruta no usa `limitPosition`.
- Quien se ahoga en la zona Central del Malecón puede reaparecer hasta a unos 300 m (`getSafePromenadeRespawn`).
- Al destruir la Luna del Río, los choques de sus cabinas quedan: se puede seguir de pie en el aire donde había una.
- En Equipos en el Malecón nunca salen los regalos extra de la zona (en el Valle, unos 19 por ronda): `spawnZoneLoot` compara la altura con el agua del Valle (`WATER_LEVEL`) y no con `map.waterLevel`. Está en `rust/cocora-sala/src/botin.rs`.
- En una segunda Práctica en la misma sala, los carros de la consola desaparecen antes de llegar al tope de 10: la lista de carros de `rust/cocora-sala/src/practica.rs` no se vacía entre partidas.
- Con `TRUST_PROXY=1`, el servidor cree en la primera dirección de `X-Forwarded-For`. Si el proxy la agrega al final en vez de reemplazar la cabecera, quien se conecta puede inventar la suya y saltarse `ADMIN_ALLOWED_IPS` y el bloqueo por intentos.
- Dos rarezas al leer el `.env`, copiadas de Node: si el archivo empieza con BOM (Bloc de notas, «UTF-8 con BOM»), la primera línea no cuenta; y una variable con solo espacios (`X=   `) toma como valor la línea siguiente. Se evitan empezando el archivo con un comentario y dejando `X=` sin espacios.
- Los demás edificios del modelo (restaurantes, comercios y bodegas del Norte y el Central) chocan con cuadrados sin girar: se choca con el aire en sus esquinas y en las terrazas. El recorte de la sección 49 solo quita el lado que tocaba el pabellón.
- Huecos en la piel: ya no queda ningún personaje que deje ver el fondo (sección «Personajes sin huecos en la piel»). Falta mirarlo jugando. Queda por decidir la tela de dentro que se ve en los de dos caras: en la falda de maga y el vestido de la novia sale como manchas oscuras. Para un cuerpo nuevo: probar primero `node tools/close_skin_seams.mjs <id>` y mirar `skinStretch`; si estira demasiado, añadirlo a `OPEN_SEAMS` y correr `node tools/ajustes_skins_p2.mjs <id>`.
- El pibe tiene 27 225 triángulos, por encima del tope de 25 000 de `tools/ajustes_skins_p2.mjs`: si se corre sin ids, lo simplifica. Por eso falla la prueba «GLB: neblina y pibe ≤ 25 000 triángulos» de `rigRegistry`, también en `main`.
- Confirmar en una partida con lanzacohetes que la pantalla ya no se congela (sección 17): está corregido y con prueba, falta jugarlo.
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

- **Sí:** `client/`, `rust/`, `panel/`, `desktop/`, `shared/`, `test/`, `tools/`, `CAMBIOS.md`, `CLAUDE.md` y los `.md` de `docs/`. El juego necesita los `.glb` nuevos de `client/assets/` (el mapa pesa unos 21 MB).
- **No:** `Modelos 3D/` y `assets/` de la raíz (fuentes de los modelos), `.agent/`, `.claude/`, las capturas de `docs/` (unos 13 MB) y `dist/`, que ya está ignorada.

Agrega las carpetas por nombre. Con `git add .` entraría también lo de la lista "No".

## Cómo actualizar este archivo

- Al terminar un cambio, corrige la sección que le toca o agrega una. Escribe qué cambia para el jugador y en qué archivos.
- Quita de Pendientes lo que quede resuelto.
- Después de un commit, cambia el commit de referencia de arriba y deja solo lo que siga sin llegar a `main`.
