# Cambios de la rama que aún no están en main

Qué trae de nuevo la rama `feat/texturas-casas-ventanas-puertas-paracaidas` respecto a `main` (`4db17c5`, ya fusionado aquí). Revisado el 15 de diciembre de 2026.

Cómo está armado el proyecto y qué se afecta al tocar cada parte: [CLAUDE.md](CLAUDE.md).

**Estado:** todo lo de este archivo está en la rama en GitHub, que contiene `main` hasta `4db17c5`. Lint y tipos pasan; de las pruebas solo fallan a ratos `botsMalecon` y una de `shield` (ver Pendientes).

La fusión trajo de `main` el combate por zonas del cuerpo, los abatidos en Equipos y el modo Resurgimiento (Pueblo atómico y Carguero). Cómo conviven con lo de esta rama:

- Un solo catálogo de mapas: ids en `shared/maps.js`, generadores en `shared/map/mapRegistry.js`.
- Battle Royale, Equipos y Práctica usan el mapa elegido en la sala; Resurgimiento usa su escenario sin cambiar esa elección (`lobbyChosenMapId`).
- El cuerpo por zonas respeta la cobertura (`coverBodyDrop` en `shared/hitbox.js`).
- El reloj de la zona empieza cuando todos aterrizan, también en el Malecón.

## Modo Zombie: núcleo (23 de diciembre de 2026)

Modo nuevo en el menú: supervivencia cooperativa por rondas, solo humanos, en el Pueblo atómico y de noche. No cambia los demás modos.

- **Ajustes y reglas** (`shared/zombieMode.js`, `ZOMBIE_CONFIG`): todo lo que se puede tocar (vida, cantidades, tiempos, puntos y los costos de la fase siguiente) y las fórmulas puras.
  - Zombis por ronda: `4 + 2r + 0,15r²`, y la mitad más por cada jugador extra (6 en la ronda 1, 39 en la 10).
  - Vida: 150, +100 por ronda hasta la 9 y ×1,1 por ronda después.
  - Paso: trotan (4,2 m/s) en las rondas 1–2 y corren (6,4 m/s) desde la 3; en la primera ronda de cada paso un tercio va al anterior. Antes caminaban hasta la ronda 2 y corrían desde la 5.
- **Servidor** (`server/room/zombies.js`, estado en `room.zombieMatch`):
  - Rondas con cola de aparición, tope de 24 vivos y 5 s de pausa entre rondas.
  - Los zombis son participantes con `isZombie` (cuerpos propios, ver «Cuerpos de zombi»): reciben balas, cabeza y explosiones como cualquiera. Van al jugador más cercano por la malla de los bots y golpean (50 de daño cada 0,8 s).
  - Puntos: +10 por impacto, 60 por baja, 100 a la cabeza y 130 con el machete. `spendZombiePoints` queda listo para las compras.
  - Se empieza con pistola (15 + 32 balas), machete, 2 granadas y 500 puntos. La vida vuelve sola tras 5 s sin golpes.
  - Quien cae vuelve al empezar la ronda siguiente; sin nadie en pie termina la partida (ronda, bajas y puntos).
- **Cliente:** tarjeta «Zombie» en el menú, marcador (`client/js/ui/zombieHud.js`: ronda en números romanos, puntos con las ganancias flotando, zombis que faltan y aviso de ronda) y pantalla final propia.
- Prueba nueva: `test/zombieMode.test.js`. Probado en el juego: empieza, se ve de noche, los zombis llegan y golpean, y termina. Disparar y ver subir los puntos en pantalla solo está cubierto por la prueba.
- **Barreras y armas de pared** (sitios y precios en `ZOMBIE_LAYOUT`, `shared/zombieMode.js`):
  - Cuatro muros norte-sur parten el pueblo en franjas. Se empieza en la del centro; de pie junto a un muro, **E** lo compra (750, 1000 y 1250 puntos) y se quita entero. Los zombis solo nacen en las franjas abiertas.
  - Seis puestos de armas: revólver (500) y subfusil (1000) en el centro; escopeta, carabina, AK-47 y ametralladora (hasta 3000) en las otras franjas. Si ya se tiene el arma, se compra su munición a mitad de precio. El arma nueva reemplaza a la del mismo grupo.
  - El servidor cobra y decide (`handleZombieBuy`); el muro es la misma caja de choque en servidor y cliente (`addZombieBarriers`). Dibujo y aviso de compra en `client/js/world/zombieWorld.js`.
  - Probado en el juego: se ven los muros con su precio y los tableros, sale el aviso y se compra el revólver con E. Abrir una barrera jugando solo está cubierto por la prueba. Las balas atraviesan los muros.
- **Caja de armas y ventajas** (`ZOMBIE_PERKS` y `ZOMBIE_LAYOUT` en `shared/zombieMode.js`):
  - Caja de armas (franja del centro, 950 puntos): da al azar un arma que no se tenga, entre ocho (incluye francotirador y lanzacohetes), y la deja en la mano.
  - Tres ventajas, una vez cada una, que se pierden al caer: **Segundo Aire** (te levanta una vez con la vida llena; 500 jugando solo, 1500 con más gente), **Caldo de Costilla** (vida 250; 2500) y **Aguardiente Bravo** (+50 % de daño a los zombis con balas y machete; 2000).
  - El servidor aplica todo (`handleZombieBuy`, `zombieDamageScale`, `emitZombiePerks`); el cliente dibuja los puestos, muestra el aviso y las ventajas que se tienen junto a los puntos.
  - Probado en el juego: se ven los avisos de la caja y de las tres ventajas con su precio. Comprarlas y sus efectos solo están cubiertos por las pruebas.
- **Máquina de mejora y potenciadores** (`ZOMBIE_POWERUPS` y `ZOMBIE_CONFIG` en `shared/zombieMode.js`):
  - Máquina de mejora (Lejano Este, 5000 puntos): el arma que se lleva en la mano hace el doble de daño a los zombis y queda con el cargador lleno y munición. Una vez por arma; la mejora se pierde al caer o al cambiar el arma por otra de su grupo.
  - Potenciadores: un zombi deja uno al morir con 4 % de probabilidad (máximo 4 por ronda), dura 30 s en el suelo, se recoge al pasar y vale para todos. **Munición Llena**, **Tiro Mortal** (30 s: una bala o un machetazo mata), **Puntos Dobles** (30 s) y **Dinamita** (mueren todos los zombis vivos y 400 puntos a cada jugador).
  - Servidor: `maybeDropZombiePowerup`, `takeZombiePowerup` y la compra `upgrade` en `handleZombieBuy`. Cliente: rombos de color que giran (`zombieWorld.js`), cartel al recogerlo y contador de los que duran junto a los puntos.
  - Probado en el juego: el aviso de la máquina y, con mensajes simulados, los rombos, el cartel y el contador. Recogerlos y sus efectos solo están cubiertos por las pruebas.
- **Cuerpos de zombi** (`ZOMBIE_BODY_VARIANTS` en `client/js/player/characterModels.js`; ids en `characters` de `ZOMBIE_CONFIG`):
  - Siete cuerpos hechos con Meshy como los demás personajes (`meshy_output/personaje-zombi1…7`): hombre, mujer, viejo, vieja, gordo, flaco y deforme. Cada zombi sale con uno al azar.
  - Van en una lista aparte de `CHARACTER_VARIANTS`: no salen en el selector de la sala, no se precargan y no entran en las pruebas de los 20 cuerpos. Se cargan al aparecer el primero.
  - **No pasarles `tools/fix_skin_weights.mjs`:** al zombi 1 le dejó la malla en picos. Se usan tal como salen de `build_meshy_character.mjs`.
  - Probado en el juego: en una partida se vieron bien el hombre, el gordo y el flaco, caminando. Mujer, viejo, vieja y deforme no se han visto de cerca.
  - Al morir y mirar por los ojos de un zombi, los brazos usan la ropa del soldado base (`setArmsOutfit` fallaba por no tener ropa propia).
  - La caja de armas ya no falla a ratos en su prueba: un arma sustituida por otra de su grupo puede volver a salir.
- **Extremidades** (`limbs` de `ZOMBIE_CONFIG`, `ZOMBIE_LIMBS` y `zombieLimbHit` en `shared/zombieMode.js`):
  - El daño en un brazo o una pierna se acumula en esa extremidad; al pasar del 30 % de la vida máxima del zombi (mínimo 30), la pierde. El lado sale del punto del impacto respecto a su cuerpo (`hitZombieLimb`, llamado desde `zombieDamageScale`); si esa ya no está, cuenta para la otra.
  - Con una pierna va al 60 % de su paso; sin las dos se arrastra a 0,9 m/s (`isProne` y `MOVE_MODE.PRONE_CRAWL`, la animación de cuerpo a tierra). Con un brazo pega el 70 % y sin brazos el 40 %.
  - **En la cabeza muere** de un tiro o un machetazo (`headshotKills`). Cambia el equilibrio de las rondas altas; se apaga ahí mismo.
  - Mensaje nuevo `ZOMBIE_LIMB` (`{ id, limbs }`) y `limbs` en el estado del modo. El cliente encoge el hueso del codo o de la rodilla en cada fotograma, justo después de animar (`updateZombieAvatars` en `main.js`): los clips devuelven la escala, así que hacerlo cada cierto tiempo no sirve.
  - Probado en el juego solo con un mensaje simulado: se ve al zombi sin antebrazos. Perder piernas y arrastrarse solo están cubiertos por la prueba; no hay sangre ni trozo que caiga.
- **Golpe y machete:** el cliente escucha `ZOMBIE_ATTACK` y el zombi lanza el tajo del machete como zarpazo (`triggerFireEffect`); el machete no se dibuja (`updateZombieAvatars` oculta `weapons.fists`). Visto en el juego. No hay animación de mordida propia.
- **Dificultad por jugadores:** `zombieCrowdScale(jugadores)` (`perPlayer` de `ZOMBIE_CONFIG`). Solo, todo queda como estaba; cada jugador real de más suma 75 % de zombis por ronda, 25 % de vida, 10 % de golpe, 5 % de velocidad (tope 1,25), una ronda de adelanto en el paso, 8 zombis vivos a la vez (tope 64) y 40 % más ritmo de aparición. Se calcula al empezar cada ronda con los jugadores que siguen en la partida. El modo no lleva bots (se quitan al empezar).
- **Sonidos:** 36 muestras `zombie_*` en `client/assets/sounds/zombies/` (14 gruñidos, 7 de ataque, 4 de mordisco, 6 de dolor, 5 de muerte), hechas con `node tools/build_zombie_sounds.mjs` a partir del paquete CC0 de criaturas que ya usaban el oso y el jaguar, bajadas de tono. Las reproduce `audio.playZombieVoice` desde `main.js`: gruñido cada 3–9 s por zombi, ataque o mordisco al golpear, queja al recibir daño y grito al morir. Se cargan al empezar la partida (`DEFERRED_SAMPLE`). Oídos en el juego gruñido, ataque y mordisco; dolor y muerte no (el navegador de prueba no puede disparar).
- **Falta (fases siguientes):** animación de mordida, sangre y trozos al perder una extremidad, perros zombi (necesitan esqueleto de cuatro patas), barricadas, rondas especiales, auto-reanimación, animación del golpe y sonidos propios, y un mapa cerrado hecho para el modo.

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

## Guía de personajes 3D (21 de diciembre de 2026)

- `docs/PERSONAJES_3D.md`: cómo se hace un personaje jugable, de la imagen de Meshy al registro en el juego.
- `tools/simplify_character.mjs`: reduce el modelo de Meshy a ~25k triángulos (antes era un script suelto fuera de git).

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
- **Novia, textura nueva:** hecha con Meshy a partir de una imagen de referencia (tela vieja y deshilachada, tono marfil) y puesta sobre las UV de siempre; el rig no cambió. Detalle y archivos de trabajo: [docs/PROGRESO_PERSONAJE_3D.md](docs/PROGRESO_PERSONAJE_3D.md).
- **Casas del Cocora más anchas:** las fincas modulares v1 y v2, `finca_destructible` y la choza salen 1,3 veces más anchas (`casa.json` `{ "ancho": 1.3 }`, opción nueva de `tools/bake_casas_3d.mjs`); la altura no cambia. El espacio libre sobre la cabeza ya era de 2,4 a 4,5 m en las plantas bajas. Áreas pisables: choza 19→37 m², finca 75→133, modular v1 29→59, modular v2 42→89. Las 9 casas siguen colocándose en 24 semillas. Las puertas dobles pueden medir hasta ~2,4 m (se derriban con la jamba de su lado). Hubo que regenerar las huellas del mapa (`test/fixtures/mapFingerprint.golden.json` y `DEFAULT_MAP_FINGERPRINT`).
- **Árbol de niebla:** las mismas hojas con forma (1 918 → 2 660 triángulos; son 225 y no tienen versión lejana: en una vista de bosque el fotograma tarda ~11 % más). Los racimos de los dos árboles quedan dentro de su caja original, así no cambian de tamaño.
- **Árbol de selva:** hojas con forma (racimos recortados, `tools/build_jungle_leaves.mjs`; 2 998 → 2 782 triángulos) y raíces que siguen el terreno en pendiente (`client/js/world/treeRoots.js`, solo dibujo: la colisión no cambia). El hueco máximo bajo las raíces pasa de 3,2 a 0,8 m. La versión lejana del árbol no cambia.
- **Petro, hueco en la espalda del saco:** los cortes de la axila (los que evitan que el brazo arrastre la tela) dejaban ver el fondo al apuntar y correr. `character_daniel.glb` lleva ahora un forro por dentro (670 triángulos, pesos de columna, total 11 138) que lo tapa; las láminas no cambian (59). Queda una abertura pequeña al nadar.
- **El Pibe, machete en el cinto:** con la pantaloneta que vuela la hoja quedaba a 10-13 cm de la pierna; ahora `rigRegistry.js` le limita lo que sale la cadera (`holster.beltMaxOut`, 0,14 m) y queda a 1-8 cm. `measureHolsterFit` acepta esa excepción para cualquier personaje.
- **Cobertura baja sin asomarse:** los brazos son del clip `anim_cubrirse_bajo`; la guardia del arma ya no los aplasta (`tpCarry.js`, `coverLow`). Prueba de regresión del conjunto: `test/animPipeline.test.js`. Estado de la auditoría: [docs/PROGRESO_FIX_ANIMACIONES.md](docs/PROGRESO_FIX_ANIMACIONES.md).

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

Informe: [AUDITORIA_INDIVIDUAL_SKINS.md](AUDITORIA_INDIVIDUAL_SKINS.md).

- **Escala sin sombrero ni pelo.** Antes la caja completa del cuerpo medía 1,78 m, así que el sombrero de la paisa la dejaba 11 % más baja y el de la maga la agrandaba ×1,148. Ahora el hueso `head_end` queda a 1,744 m en los 20 personajes (`bodyScale` en `soldierAvatar.js`). Sin `head_end` o con `heightFrom: 'box'` se usa la caja de antes.
- **`client/js/player/rigRegistry.js`** (nuevo): excepciones opcionales por skin (`heightFrom`, `scaleOverride`, `family`, `fingers`, `hipsRest`, `handMount` ya aplican; `bodyOffsetZ` y `reachScale` están reservados y aún no los usa nadie). Un personaje nuevo sigue necesitando solo su `.glb` y una línea en `characterModels.js`. Hoy solo trae La Garra (`fingers: false`). No se movió ningún `.glb`.
- **Centro de palma** (`palmMeasure.js`, nuevo): descarta los vértices que se apartan de lado (mangas anchas). La empuñadura de la novia pasa de 4,6 a 3,3 de lado. El recorte de «60 % hacia el antebrazo» quedó **desactivado** (`PALM_KEEP_FRACTION = 1`): movía la empuñadura de todos 3,5 cm hacia los dedos, incluido el soldado base, y no acercaba a la novia ni a la ejecutiva al base. Sigue pendiente su palma corta (~8,5 frente a 12,9 del base).
- **Herramientas**: `tools/lib/avatarNode.mjs` ahora carga los 20 cuerpos (antes 15 de ellos caían al soldado base y salían con sus números) y `skinStretch.mjs` mide también `vault`, `trepar` y `abatido`. Con los cuerpos reales, el peor estiramiento es el de la novia (215 láminas, 22 cm), seguida de la paisa (80) y Petro (67).
- Pruebas nuevas: `test/rigRegistry.test.js`.

## 26. Personajes: reparación de pesos y limpieza de .glb (auditoría de skins, P1 y P2)

Detalle y tabla antes/después: [PROGRESO_AJUSTES_SKINS.md](PROGRESO_AJUSTES_SKINS.md).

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
- [ENCARGO_ARTISTA_3D.md](ENCARGO_ARTISTA_3D.md): lo que queda por hacer a mano en Blender, con reglas del juego, orden de trabajo y cómo comprobarlo.

## 30. Color de la Novia

- `colorScale` en `rigRegistry.js` (0,5 para la Novia) oscurece el color del cuerpo en `soldierAvatar.js`. Con el vestido casi blanco, el sombreado toon del juego lo quemaba y se veía una silueta lisa; ahora se distinguen los pliegues del vestido y del velo. Se verificó en el lobby del juego. Se puede subir hacia 0,6 si se prefiere más blanco.
- El fusil que cruza la cara de Pibe al apuntar no es un fallo de su pose: todos apuntan igual y su melena rizada es la que choca con la culata. No se tocó.

## 31. Borde de silueta en los personajes (calidad alta)

- `client/js/player/charOutline.js` (nuevo): segunda copia de la malla con piel, con las caras al revés y empujada 1 cm a lo largo de las normales, en casi negro. Comparte geometría y esqueleto con el cuerpo y el material es uno solo. `soldierAvatar.js` la añade en los avatares ajenos cuando el preset lleva `outline: true`, que hoy solo es **alta** (`core/quality.js`). El avatar propio no la lleva (su material se funde al acercar la cámara).
- Cuesta un segundo dibujo de cada cuerpo (hasta 25 000 triángulos más por jugador cercano): por eso no está en media. Con WebGPU no tiene efecto (no usa `onBeforeCompile`); la copia queda tapada por el cuerpo. No se midió en una GPU real.
- Hallazgo: el postproceso ya incluía bloom, saturación, contraste y viñeta (`core/postFx.js`, calidades media y alta); no se tocó.
- `tools/capture_personajes.mjs` acepta `--calidad alta` para ver el borde.

## Resumen de la línea de trabajo de personajes (auditoría de skins)

Ver [AUDITORIA_INDIVIDUAL_SKINS.md](AUDITORIA_INDIVIDUAL_SKINS.md), [PROGRESO_AJUSTES_SKINS.md](PROGRESO_AJUSTES_SKINS.md) y [ENCARGO_ARTISTA_3D.md](ENCARGO_ARTISTA_3D.md). Lo que queda: pesos, falda y pelo de varios personajes necesitan trabajo manual de un artista; ningún método automático probado (reparto por sectores, pesos de Blender, suavizado de brazos) mejoró la piel.

## Mensajes de red nuevos (`shared/protocol.js`)

- **Cliente → servidor:** `MAP_LOADING`, `MAP_READY`, `PLAYER_INTERACT_ATTRACTION`, `PICK_FRUIT`, `SET_TIME_OF_DAY`, `DEV_SPAWN_VEHICLE`, `DEV_TELEPORT`.
- **Servidor → cliente:** `MALECON_PROP_DESTROYED`, `MALECON_TREE_HIT`, `MALECON_TREE_FELLED`, `ATTRACTION_STATE`, `CONTAINERS_DESTROYED`, `FRUIT_STATE`, `TIME_OF_DAY_CHANGED`, `BULLET_IMPACT`.
- **Otros:** botón `COVER` y modos `vault_climb`, `vault_hood` y `vault_window` (`shared/config.js`).

Servidor y clientes deben tener la misma versión.

## Pendientes

Por decidir:

- Autor y permiso de uso del barco (`Mapas/Barco carguero _v1/`): el archivo no lo dice.
- Permiso de uso de los modelos de `Modelos 3D/Contenedores/`: los archivos no lo dicen. Confirmarlo antes de subirlos a GitHub y completar `client/assets/models/CREDITOS.md`.
- Cerca de 2 m del sector Norte que separa la boca del caño y su puente del resto del sector.

Por hacer:

- Huecos en la piel: ya no queda ningún personaje que deje ver el fondo (sección «Personajes sin huecos en la piel»). Falta mirarlo jugando. Queda por decidir la tela de dentro que se ve en los de dos caras: en la falda de maga y el vestido de la novia sale como manchas oscuras. Para un cuerpo nuevo: probar primero `node tools/close_skin_seams.mjs <id>` y mirar `skinStretch`; si estira demasiado, añadirlo a `OPEN_SEAMS` y correr `node tools/ajustes_skins_p2.mjs <id>`.
- El pibe tiene 27 225 triángulos, por encima del tope de 25 000 de `tools/ajustes_skins_p2.mjs`: si se corre sin ids, lo simplifica.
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
