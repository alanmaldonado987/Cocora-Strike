# Cambios de la rama que aún no están en main

Qué trae de nuevo la rama `feat/texturas-casas-ventanas-puertas-paracaidas` respecto a `main` (`4db17c5`, ya fusionado aquí). Revisado el 15 de diciembre de 2026.

Cómo está armado el proyecto y qué se afecta al tocar cada parte: [CLAUDE.md](CLAUDE.md).

**Estado:** todo lo de este archivo está en la rama en GitHub, que contiene `main` hasta `4db17c5`. Lint y tipos pasan; de las pruebas solo fallan a ratos una de `shield` y una de `teamMode` (ver Pendientes).

La fusión trajo de `main` el combate por zonas del cuerpo, los abatidos en Equipos y el modo Resurgimiento (Pueblo atómico y Carguero). Cómo conviven con lo de esta rama:

- Un solo catálogo de mapas: ids en `shared/maps.js`, generadores en `shared/map/mapRegistry.js`.
- Battle Royale, Equipos y Práctica usan el mapa elegido en la sala; Resurgimiento usa su escenario sin cambiar esa elección (`lobbyChosenMapId`).
- El cuerpo por zonas respeta la cobertura (`coverBodyDrop` en `shared/hitbox.js`).
- El reloj de la zona empieza cuando todos aterrizan, también en el Malecón.

## Resumen

| Área | Qué cambia para el jugador |
|---|---|
| Mapa nuevo | Gran Malecón del Río (Barranquilla), se elige en la sala junto al Valle del Cocora |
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

## 19. Migración del servidor a Rust: fase 1a

No cambia el juego. Mide los riesgos de la fase 1 ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1a»).

- **Rapier:** el de Rust (`rapier3d 0.36.1`) da los mismos 200.000 rayos que el WASM del juego en los cuatro mapas. El servidor de Node sigue en JavaScript hasta la fase 2.
- **Matemáticas:** `cocora-math` reproduce bit a bit el ruido de `shared/math.js` y 17 de las 21 funciones de `Math` que usa `shared/`. `sin`, `cos`, `pow` y `atan2` de V8 no se pueden reproducir, así que `shared/` usa ahora las suyas (`shared/detMath.js`, puerto de `libm`), iguales bit a bit en Node, navegadores y Rust. Cambia 288 llamadas en 36 archivos de `shared/`; los mapas se mueven como mucho 1,1·10⁻¹¹ m. ESLint prohíbe `Math.sin`, `Math.cos`, `Math.pow`, `Math.atan2` y `**` en `shared/`.
- **`Math.pow` difería entre sistemas:** V8 usa el de la biblioteca C, así que un servidor Linux y un cliente Windows podían generar los objetos del mapa con un ULP de diferencia (esperado; medido solo en Windows con Node 24). Con `dpow` ya no.
- **WASM desde Node:** `npm run wasm` compila `rust/cocora-wasm` en `shared/wasm/` (no va a git). Da lo mismo que JS y, para el ruido, tarda el doble.

Se regeneró `test/fixtures/mapFingerprint.golden.json` (cambian `colliders`, `exclusion` y `props` en un ULP). Esas 3 pruebas fallaban en Linux; si la causa era `Math.pow` o `Math.sin`, ahora deberían pasar (sin comprobar en Linux).

Archivos: `shared/detMath.js` (nuevo) y 36 archivos de `shared/` que lo usan, `eslint.config.js`, `rust/cocora-math/src/{js,noise,grid,geom}.rs`, `rust/cocora-rapier-paridad/`, `rust/cocora-wasm/`, `tools/rust/{vectoresMath,vectoresRuido,escenaRapier,compilarWasm}.mjs`, `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml`, `detMath`, `cocoraWasm` y `mapFingerprint`.

## 20. Migración del servidor a Rust: fase 1b

No cambia el juego. El crate nuevo `rust/cocora-map` genera el terreno base del Valle del Cocora y el cauce del río igual que `shared/`, bit a bit ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1b»).

- Misma malla de alturas y superficies en cinco semillas, mismas consultas de suelo y mismo nivelado de plataformas (incluidas las 25 del mapa por defecto).
- Rust la genera en 63 ms; Node, en 197 ms. Desde Node, el WASM tarda unos 65 ms.
- Los datos que lee el terreno se hornean con `node tools/rust/hornearValle.mjs`. El CI avisa si quedan viejos, y también si alguien cambia el terreno en `shared/` sin cambiar el puerto.
- La fase 1 tiene ahora seis subfases: la 1c son las estructuras y props del Valle.

Archivos: `rust/cocora-map/`, `rust/cocora-wasm/src/lib.rs`, `tools/rust/{hornearValle,vectoresValle}.mjs`, `test/cocoraWasm.test.js`, `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 21. Migración del servidor a Rust: fase 1c-1

No cambia el juego. `rust/cocora-map` arma ahora también las estructuras del Valle del Cocora igual que `shared/map/buildings.js`, bit a bit ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1c-1»).

- Cuevas, puentes, plaza con el árbol de Navidad, troncos, ruinas, monumento, cráter con el helicóptero, edificaciones de época y casas destructibles con puertas, vidrios, contraventanas y botín, más los acantilados finales. En cinco semillas son iguales las 22 secciones del contexto y toda la traza de mutaciones (cada caja, cilindro, nivelado, exclusión y botín, en el mismo orden).
- También los índices espaciales de colisiones y exclusión, `toFixed` y `getGroundHeightAt` con los puentes (con tramos caídos).
- Rust arma las estructuras en 29 ms; Node, en 66 ms.
- Los datos grandes (proxys de colisión, casas, puentes y eventos) se hornean a un binario, `rust/cocora-map/datos/estructuras.bin` (307 KB), con `node tools/rust/hornearValle.mjs`. El CI avisa si queda viejo y si alguien cambia las estructuras en `shared/` sin cambiar el puerto.
- La 1c quedó partida en dos; la 1c-2 está en la sección 22.

Archivos: `rust/cocora-map/` (`src/{huella,datos,espacial,ayudantes,contexto}.rs`, `src/estructuras/`, `datos/`), `rust/cocora-math/src/js.rs` (`to_fixed`), `rust/cocora-wasm/src/lib.rs`, `tools/rust/{huellaValle,hornearValle,vectoresValle,vectoresMath}.mjs`, `test/cocoraWasm.test.js`, `.github/workflows/rust.yml`, `.gitattributes` y `.gitignore` (las trazas de `rust/cocora-map/tests/data/trazas/` no van a git). Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 22. Migración del servidor a Rust: fase 1c-2

No cambia el juego. `rust/cocora-map` arma ahora el mapa completo del Valle del Cocora: el mismo que `generateMap(seed, 'cocora')`, bit a bit ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1c-2»). Con esto la fase 1c queda cerrada.

- Los props de `shared/map/props.js`: rocas, cercas, cobertura, vegetación, fauna, bancos, faroles, senderos y escalinatas. En cinco semillas son iguales las 27 listas, las colisiones, las exclusiones, los arbustos de sigilo, la fauna y toda la traza de mutaciones.
- Las formas de las rocas y los troncos (`rockShape.js`, `natureColliders.js`), cuyos contornos se hornean con `node tools/rust/hornearValle.mjs`.
- El mapa armado (`assembleMap`), con sus consultas de piso, agua, arbustos, botín (con `resolveSlidingHorizontal`) y bloques. El hash del mapa entero, que incluye 3.500 respuestas de esas consultas, es el mismo que en Node.
- Rust arma el mapa completo en 97 ms; Node, en 264 ms.
- El CI vigila también `props.js`, `rockShape.js`, `natureColliders.js`, `mapGen.js`, `mapRegistry.js`, `maps.js`, `physics/collision.js`, `sights.js` y `suppressor.js`.

Archivos: `rust/cocora-map/` (`src/{formas,deslizar,mapa,contexto}.rs`, `src/props/`, `src/valle_datos.rs` generado), `rust/cocora-wasm/src/lib.rs` (`valle_huella_mapa`), `tools/rust/{huellaValle,hornearValle,vectoresValle}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 23. Migración del servidor a Rust: fase 1d-1

No cambia el juego. `rust/cocora-map` arma ahora los dos escenarios pequeños, Pueblo atómico y Carguero, iguales bit a bit a los de `generateMap` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-1»). La fase 1d se partió: el Gran Malecón queda para la 1d-2.

- Los datos de los escenarios (modelos del Pueblo, contenedores y barco) se hornean con `node tools/rust/hornearEscenarios.mjs`.
- Pueblo atómico: casas, cercas, árboles, objetos, choques, paredes del borde, zona y botín.
- Carguero: el barco con sus puertas y vidrios, las pilas con la marca de cada contenedor, el suelo con y sin `refY`, las salidas de cada bando y el botín.
- En cinco semillas son iguales todas las secciones y 3.600 respuestas de las consultas, y con ellas el hash del mapa.
- Las consultas del mapa pasaron a un rasgo común (`ConsultasMapa`) que usan el Valle y los escenarios.
- Rust arma el Pueblo en 0,6 ms y el Carguero en 2,9 ms; Node, en 24 ms y 16 ms.
- El CI vigila también `shared/map/scenarios/` y `shared/map/containers.js`.

Archivos: `rust/cocora-map/` (`src/consultas.rs`, `src/escenarios/` con `datos.rs` generado, y cambios pequeños en `mapa.rs`, `espacial.rs`, `terreno.rs` y `lib.rs`), `rust/cocora-wasm/src/lib.rs` (`escenario_huella_mapa`), `tools/rust/{huellaEscenarios,hornearEscenarios,vectoresEscenarios}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 24. Skills del proyecto para Claude Code

No cambia el juego. En `.claude/skills/` quedan seis skills para que los Claude de todos los desarrolladores trabajen igual. Claude las carga solo cuando la tarea es de su tema:

- `cocora-desarrollo`: convenciones (idioma, módulos, encabezados, JSDoc, constantes), código limpio, reglas de mapas y cómo cerrar una tarea y escribir un commit.
- `cocora-arquitectura`: servidor autoritativo, `shared/` determinista y los patrones en uso: sala por mezclas, tick fijo, predicción y reconciliación, validación en el borde, registros, generadores por pasos, índices espaciales e instancias. Trae recetas para una acción nueva, un dato de la instantánea, un objeto del mapa y un mapa nuevo.
- `cocora-dependencias`: las librerías consolidadas del proyecto y qué revisar antes de agregar o actualizar una (npm o crate).
- `cocora-pruebas`: `node:test`, nombres de las pruebas, pruebas inestables, Playwright y verificación en el navegador.
- `cocora-rust-paridad`: reglas para portar a Rust bit a bit y cómo se demuestra la igualdad.
- `cocora-assets-3d`: ambientación de época, modelos reales, créditos, optimización y colisión horneada.

`.claude/` entra a git salvo `launch.json` (tiene la contraseña de admin de pruebas) y `settings.local.json`, que quedan en `.gitignore`. `CLAUDE.md` dice cuándo usar cada skill.

## 25. Migración del servidor a Rust: fase 1d-2a

No cambia el juego. `rust/cocora-map` arma ahora los sectores Central y Norte del Gran Malecón, iguales bit a bit a los de `generateMaleconMap` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2a»). El Malecón se partió en tres: siguen la Zona Sur (1d-2b) y el mapa unido (1d-2c).

- Los datos del Malecón se hornean a `rust/cocora-map/datos/malecon.bin` con `node tools/rust/hornearMalecon.mjs`.
- Central y Norte: barandas, miradores, muro de la orilla, palmeras y mangles, destructibles, Luna del Río, carrusel, botín, rejillas y las consultas propias del Malecón.
- El reloj de atracciones mueve las cabinas y los caballos igual que en JS.
- En cinco semillas son iguales las 43 secciones y 3.249 respuestas de las consultas, y con ellas el hash del mapa.
- `deslizar_horizontal` recibe ahora el `worldHalf` del mapa (el Valle pasa el suyo).
- Rust arma cada sector en 2,3 ms; Node, en 8 a 9 ms.
- El CI vigila también `shared/map/malecon*.js`, `ferrisRide.js` y `shared/fruitTrees.js`.

Archivos: `rust/cocora-map/` (`src/malecon/`, `datos/malecon.bin` generado, y cambios pequeños en `datos.rs`, `deslizar.rs`, `consultas.rs`, `espacial.rs` y `lib.rs`), `rust/cocora-wasm/src/lib.rs` (`malecon_sector_huella`), `tools/rust/{huellaMalecon,hornearMalecon,vectoresMalecon}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 26. Migración del servidor a Rust: fase 1d-2b-1

No cambia el juego. `rust/cocora-map` arma ahora el trazado y el suelo de la Zona Sur del Gran Malecón, iguales bit a bit a los de `maleconSouthLayout.js` y `generateMaleconMap(seed, 'malecon_sur')` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2b-1»). La Zona Sur se partió en dos: siguen sus colisionadores y piezas móviles (1d-2b-2).

- Las constantes exportadas de `maleconSouthLayout.js` se hornean en `malecon.bin` con `node tools/rust/hornearMalecon.mjs`.
- Trazado: franjas del malecón, orilla real, caños y su bifurcación, rotonda de la Aleta, Calle 72 y mando del puente levadizo.
- Zonas: bodegas, patios, vías, plazas, arena, parqueadero y reubicación del botín y los vehículos.
- Suelo: alto del terreno, superficie, agua, orilla, corriente, rejillas, lugares, botín y vehículos.
- Son iguales los 7.250 casos del trazado y las zonas, y en cinco semillas las 16 secciones sin colisionadores y las 4.101 consultas del suelo.
- Rust arma el suelo del Sur en 16 ms; Node arma el sector entero, con sus colisionadores, en 310 ms.
- `southContext` se compara ahora sin sus funciones también en Central y Norte, donde es `null` (sus vectores no cambian).

Archivos: `rust/cocora-map/src/malecon/sur/` (nuevo), cambios pequeños en `malecon/{corredor,datos,mod,sector}.rs`, `datos/malecon.bin` generado, `tools/rust/{huellaMalecon,vectoresMalecon,geometriaSur}.mjs` y `rust/cocora-map/tests/malecon_sur_paridad.rs`. Pruebas: `cargo test --manifest-path rust/Cargo.toml`.

## 27. Migración del servidor a Rust: fase 1d-2b-2

No cambia el juego. `rust/cocora-map` arma ahora la Zona Sur entera del Gran Malecón, igual bit a bit a `generateMaleconMap(seed, 'malecon_sur')` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2b-2»). Con esto los tres sectores tienen puerto; sigue el mapa unido (1d-2c).

- Colisionadores del paseo, los puentes, el levadizo, la Aleta, la zona industrial, la plaza y el lado ciudad, en el mismo orden que JS.
- Piezas móviles del parque (carros chocones, sillas voladoras y barco) y tablero levantado del levadizo.
- El reloj de atracciones apaga la baranda del tablero con el puente arriba, como `updateSouthClock`.
- En cinco semillas son iguales las 43 secciones, las 3.291 consultas (con 42 pasos del levadizo) y el hash del mapa, con 20.811 colisionadores.
- `malecon_sector_huella` del WASM acepta `malecon_sur`.
- Rust arma el Sur en 29 ms; Node, en 337 ms.

Archivos: `rust/cocora-map/src/malecon/sur/{paseo,industria,ciudad,parque,colisiones}.rs` (nuevos), cambios en `malecon/{mod,moviles,muro,sector}.rs` y `sur/{mod,suelo,trazado,zonas}.rs`, `rust/cocora-wasm/src/lib.rs`, `tools/rust/{huellaMalecon,vectoresMalecon,piezasSur}.mjs`, `rust/cocora-map/tests/malecon_sur_piezas.rs`, `malecon_paridad.rs` y `test/cocoraWasm.test.js`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 28. Migración del servidor a Rust: fase 1d-2c-1

No cambia el juego. `rust/cocora-map` tiene los datos del mapa unido del Gran Malecón y sus piezas sueltas, iguales bit a bit a las de `maleconUnified.js` y `skatepark.js` ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2c-1»). El mapa unido se partió en dos: sigue el ensamblado y el hash de `generateMap(seed, 'malecon_rio')` (1d-2c-2).

- Datos horneados: constantes del mapa unido, rejilla del skatepark y fases largas de la tormenta (55 piezas en `malecon.bin`).
- Tramos, límites, zona de tormenta y límite del mapa.
- Bosquecitos y mallas de las urbanizaciones del Norte y del Central, y choques de los extremos.
- Piso del skatepark y bodegas del Norte con su botín (la zona industrial del Sur acepta otra lista de bodegas).

Archivos: `rust/cocora-map/src/malecon/unido/` (nuevo), cambios en `malecon/mod.rs` y `sur/{industria,zonas}.rs`, `tools/rust/{huellaMalecon,vectoresMalecon,geometriaUnido}.mjs`, `rust/cocora-map/tests/malecon_unido_piezas.rs` (nuevo) y `malecon_paridad.rs`. Pruebas: `cargo test --manifest-path rust/Cargo.toml`.

## 29. Migración del servidor a Rust: fase 1d-2c-2

No cambia el juego. `rust/cocora-map` arma ahora el Gran Malecón entero, igual bit a bit a `generateMap(seed, 'malecon_rio')` en cinco semillas, contando sus consultas (la geometría del Malecón no depende de la semilla: entre semillas solo cambia el botín) ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1d-2c-2»). Con esto se cierra la fase 1d: todos los mapas tienen puerto. En Rust se arma en 92 ms; en Node, en 721 ms.

- Los tres sectores colocados en sus tramos: el índice de cada sector sigue siendo el suyo y el del mapa unido guarda una copia, que se mantiene igual con cada tick del reloj.
- Lo que solo tiene el mapa unido: franjas y mallas del lado ciudad, bodegas del Norte, límites, choques, piezas mudadas, skatepark y monte del Sur.
- Árboles, destructibles, atracciones, hitos, botín, vehículos, suelo, rejillas y consultas, también como WASM (`malecon_sector_huella(seed, 'malecon_rio')`).

Archivos: `rust/cocora-map/src/malecon/unido/{colocar,mapa,piezas,monte,suelo,listas,secciones}.rs` (nuevos), cambios en `malecon/{moviles,sector,datos}.rs`, `espacial.rs`, `huella.rs` y `unido/{mod,borde}.rs`, `rust/cocora-wasm/src/lib.rs`, `tools/rust/{huellaMalecon,vectoresMalecon}.mjs`, `rust/cocora-map/tests/malecon_unido_paridad.rs` (nuevo) y `test/cocoraWasm.test.js`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 30. Migración del servidor a Rust: fase 1e-1

No cambia el juego. Crate nuevo `rust/cocora-sim`: `paso_jugador` mueve a un jugador a pie igual bit a bit que `stepPlayer` de `shared/physics/playerController.js`, en 10.000 pasos por mapa en el Valle, el Malecón, el Pueblo atómico y el Carguero ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1e-1»). Por cada 10.000 pasos tarda 20 ms en Rust frente a 45 ms en Node en el Valle, y 26 ms frente a 134 ms en el Malecón. Los vehículos y la Luna del Río quedan para la 1e-2.

- Suelo, aire, salto, agacharse, cuerpo a tierra, plancha, deslizarse, nadar y salir trepando del río, saltar obstáculos y contenedores, cobertura, caída libre y paracaídas, abatido, arma emplazada, curación y escudo.
- Las consultas al mapa (`collision.js`, `vault.js`, `cover.js`) pasan por un trait que implementan los cuatro mapas, sin Rapier.
- Un recorrido con semilla (`tools/rust/recorridoSim.mjs` y su copia `recorrido.rs`) prueba el paso; también como WASM (`sim_huella`).

Archivos: `rust/cocora-sim/` (nuevo), cambios menores en `rust/cocora-map/src/escenarios/{mod,pueblo,carguero}.rs` y `malecon/unido/{suelo,secciones}.rs`, `rust/cocora-wasm/`, `tools/rust/{hornearSim,huellaSim,vectoresSim,recorridoSim}.mjs` (nuevos), `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 31. Gesto de las manos al saltar, también después de salir del río

Tras salir trepando del río del Malecón una vez, en primera persona ya no se veía el gesto de las manos al saltar barandas, rejas o capós. `stepPlayer` crea `climbedOutOfWater`, `diveStarted` y `diveLanded` a medio camino y `resetStepEvents` no los borra, así que el cliente, que reutiliza su objeto de eventos, los veía en true para siempre. Ahora el controlador los pone en false antes de cada paso (`clearStickyStepEvents`). `shared/` no cambia, porque el puerto de Rust copia ese reinicio bit a bit.

Archivos: `client/js/player/controller.js` y `test/eventosPegados.test.js` (nueva). Prueba: `eventosPegados`.

## 32. Migración del servidor a Rust: fase 1e-2

No cambia el juego. `rust/cocora-sim` completa `stepPlayer`: vehículos (con el helicóptero), saltar por encima del capó de un carro y el pasajero de la Luna del Río dan lo mismo bit a bit que `shared/` en los cuatro mapas jugables ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1e-2»). Por cada 10.000 pasos de conducción tarda 22 ms en Rust frente a 41 ms en Node en el Valle, y 99 ms frente a 198 ms en el Malecón.

- `stepVehicle` y `stepHelicopter` (`vehicleController.js`, `helicopterController.js`, `bodyPush.js`), con los 18 tipos de `VEHICLE_TYPES` horneados.
- En `stepPlayer`: el conductor mueve el vehículo y cada ocupante queda en su asiento; `findVaultableVehicle`; y `stepFerrisRider` dentro de la cabina, sin cobertura.
- Un recorrido con semilla (`tools/rust/recorridoVehiculos.mjs` y su copia `recorrido_vehiculos.rs`) prueba los dos; también como WASM (`sim_vehiculos_huella`).
- Los eventos del jugador en Rust ganaron `vehicle`, así que cambiaron las huellas del recorrido a pie de la 1e-1.

Archivos: `rust/cocora-sim/src/{vehiculo,helicoptero,carroceria,rueda,recorrido_vehiculos}.rs` (nuevos), `jugador.rs`, `salto.rs`, `estado.rs`, `mapa.rs` y `recorrido.rs`; `rust/cocora-map/src/malecon/unido/mapa.rs` (`giro_corredor_rueda`), `rust/cocora-wasm/`, `tools/rust/recorridoVehiculos.mjs` (nueva) y `{hornearSim,huellaSim,vectoresSim}.mjs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`. Pruebas: `cargo test --manifest-path rust/Cargo.toml` y `cocoraWasm`.

## 33. Migración del servidor a Rust: fase 1f-1

Sin parámetro en la URL el jugador predice como antes, en JS. Con `?simwasm` predice y re-simula su movimiento con el núcleo de Rust compilado a WASM; con `?simwasm=sombra` predice en JS y compara cada paso con el WASM. Pide `npm run wasm`; sin él, sale un aviso en la consola y sigue en JS ([docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Fase 1f-1»). Medido en calidad baja: los mismos FPS (topados por la pantalla), no más correcciones que en JS en el Valle y el Malecón (contadas antes de acotar `syncMap`; después no se contaron) y 0 diferencias en sombra en el Valle y el Malecón. Las medidas del Valle y parte de la sombra son de antes de acotar `syncMap` al radio del jugador y no se repitieron.

Lo que sí cambia para todos: Chrome y Node daban otros bits en `Math.exp`, `tan`, `atan`, `asin` y otras, así que la predicción del navegador se apartaba del servidor. `shared/` usa ahora `dexp`, `dtan`, `dasin` y `dacos` de `detMath.js`, y ESLint prohíbe esas `Math.*` en `shared/`.

- Puente y simulador en Rust (`cocora-sim/src/puente.rs` y `cliente.rs`, envuelto en `cocora-wasm/src/cliente.rs`).
- `client/js/net/wasmSim.js`: el paso del WASM con la firma de `stepPlayer`; copia al WASM solo los colisionadores que cambian cerca del jugador y, si algo no se puede representar o el WASM falla, da el paso en JS. También copia los tramos caídos de los puentes del Valle (`br.broken`, que quita el tablero): sin eso el WASM seguía pisando el puente entero.
- `resimulateFromServer` gana la opción `paso`. Con `?debug`, `__cocoro.simWasm()` muestra las cuentas y las correcciones.

Archivos: `client/js/net/{wasmSim.js (nuevo),prediction.js}`, `client/js/player/controller.js`, `client/js/main.js`, `shared/detMath.js`, los módulos de `shared/` que usaban esas `Math.*` (`math.js`, `grenade.js`, `ballistics.js`, `javelinLock.js`, `sights.js`, `vehicleWeapons.js`, `map/maleconSouthLayout.js` y `physics/`), `eslint.config.js`, `rust/{cocora-math,cocora-map,cocora-sim,cocora-wasm}`, `tools/rust/{vectoresMath,recorridoSim,recorridoVehiculos}.mjs`, `test/{wasmSim (nueva),detMath,cocoraWasm,eventosPegados}.test.js` y `.github/workflows/rust.yml`. Pruebas: `wasmSim`, `cocoraWasm`, `detMath` y `cargo test --manifest-path rust/Cargo.toml`.

## 34. Migración del servidor a Rust: cierre del código de la fase 1

Sin parámetro en la URL el juego es el de siempre. Con `?protowasm` las tablas binarias del `world_tick` se leen con Rust (`?protowasm=sombra` lee con los dos y compara); no da FPS y queda apagado. Con `?simwasm` o `?protowasm`, al acabar o salir de una partida el navegador manda un resumen (línea `MEDIDA` en `logs/`). `npm run repetir:rust` repite una partida grabada en el WASM y, con `--nativo`, también en Rust nativo. `npm run informes` lee las líneas `MEDIDA` y dice si pasan Predicción, Correcciones y FPS. La fase 1 sigue abierta hasta la sesión en la LAN ([docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md)); criterios en [docs/MIGRACION_RUST.md](docs/MIGRACION_RUST.md), «Cierre de la fase 1».

- El jugador puede echarse cuerpo a tierra desde el principio: el controlador del cliente no iniciaba `proneLockTimer`.
- Crate `cocora-proto`, sin dependencias.
- ESLint prohíbe también `asinh`, `acosh` y `atanh` en `shared/`.
- En `shared/` solo cambia `snapshotCodec.js` (opción `unpack`); en `server/`, `clientErrors.js` (clase `medida`).

Archivos: `rust/cocora-proto/` (nuevo), `rust/cocora-sim/src/{bitacora.rs,bin/}` (nuevos), `rust/cocora-wasm/`, `tools/replay/{replayWithRust,readReports,simLog,mapHash,stepSpy,stepSpyLoader}.mjs` (nuevos) y `replayMatch.mjs`, `tools/rust/{hornearProto,huellaProto,vectoresProto}.mjs` (nuevos), `client/js/net/{wasmProto,wasmReport}.js` (nuevos), `network.js`, `pingMeter.js`, `prediction.js` y `wasmSim.js`, `client/js/{main.js,core/errorLog.js,player/controller.js}`, `shared/snapshotCodec.js`, `server/clientErrors.js`, `package.json`, `eslint.config.js` y `.github/workflows/rust.yml`. Pruebas: `replayRust`, `readReports`, `wasmProto`, `wasmReport`, `wasmSim`, `cocoraWasm`, `clientErrors`, `simTiempoReal` y `cargo test --manifest-path rust/Cargo.toml`.

## 35. Bots que se quedaban quietos en el Malecón

Muchos bots se quedaban quietos, daban vueltas en un sitio o terminaban en el río, con la malla de navegación lista o sin ella (los primeros ~34 s). Eran varias causas distintas, todas en la IA (`shared/` no cambia):

- **Aterrizaje:** ya no caen en el agua, en un puente sobre ella ni en un recinto cerrado del que no se sale andando o cuesta salir (el pabellón de cristal). Lo decide `isEnclosed`, que explora con la física del bot.
- **Botín:** en todos los mapas, no van por un arma pesada si ya llevan otra de su grupo («un arma por grupo»), y desisten de lo que no alcanzan en vez de rondarlo (3 s sin acercarse, 8 s con malla; `botLoot.js`). Al desistir se alejan un rato. Lo mismo al ir a pie hacia un carro.
- **Borde de un puente:** el que queda por fuera de la baranda vuelve al tablero (`bridgeRimExit`).
- **Al volante:** si el carro no sale de 8 m en 6 s, se bajan; en el Malecón frenan antes del río y de los caños.

Medido con partidas simuladas de 40 s con 6 bots. Sin malla falla 1 de 350 (un bot que va y viene por la orilla de un caño); antes, 28 de 40. Con malla, 0 de 42; antes, 33 de 42.

Archivos: `server/room/{botLoot.js (nuevo),bots.js,botTactics.js}` y `test/botsMalecon.test.js`, que ahora dice la semilla cuando falla. Prueba: `botsMalecon`.

## 36. Sitios del Malecón de los que no se podía salir

Quien caía en paracaídas dentro del pabellón de cristal (Norte) o de la cancha de fútbol de la plaza del Malecón quedaba encerrado: ninguno de los dos modelos tiene puerta, el techo del pabellón se atraviesa y la reja de la cancha es muy alta para treparla. Pasaba también en otros tres sitios.

- **Pabellón:** puerta de 2 m en el vidrio del lado del río, bajo el letrero, con su marco. El muro de atrás, que se ve macizo, ya no es hueco por dentro.
- **Piso del pabellón:** la losa se dibujaba 26 cm más alta que el suelo y los pies se hundían en ella. Ahora se pisa a la altura a la que se ve (`PAVILION_SLAB`) y se sube como un escalón al entrar. Es parte del pabellón: si lo derriban, se va con él. El botín que cae adentro queda encima.
- **Cancha:** portón de 3,4 m en la reja del lado de la avenida, entre dos postes del modelo.
- **Esquina con el restaurante vecino:** la caja de choque de `destructible_restaurant_01` se metía en el pabellón y atrapaba a quien cayera ahí. Se recorta por el borde de su plataforma (`DESTRUCTIBLE_MIN_CX` en `maleconMap.js`) y queda un callejón de 2 m por el que se pasa.
- **Cabaña del bosque:** la puerta se veía de 1,2 m, pero los postes de las paredes (que no giran con ellas) se metían en el hueco y solo dejaban medio metro. Ahora paran antes del marco (`CABIN_POST` en `maleconSouthLayout.js`) y se pasa por todo el ancho que se ve. Su techo se sigue atravesando.
- **Planta química:** se ve cerrada y con techo, pero chocaban solo las paredes. Ahora va maciza (`solidRectStrips`): quien cae encima queda en el techo y se baja andando.

Las medidas de la puerta, de la losa y del portón están en `shared/map/maleconOpenings.js`; el cliente recorta con ellos la malla del GLB al cargar el sector. El cambio está también en Rust, con sus datos y vectores regenerados: las grabaciones del Malecón hechas antes ya no se repiten igual, porque el mapa es otro.

Archivos: `shared/map/{maleconOpenings.js (nuevo),ferrisRide.js,maleconMap.js,maleconSouthLayout.js,maleconExtraColliders.data.js}`, `client/js/world/{maleconOpenings.js (nuevo),maleconLoader.js}`, `tools/maleconExtraColliders.mjs`, `rust/cocora-map/` (`malecon/{sector,atracciones}.rs`, `malecon/sur/{ciudad,industria}.rs`, `datos/` y vectores), vectores de `rust/cocora-sim/` y `test/maleconEntradas.test.js` (nuevo). Prueba: `maleconEntradas`.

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

- Sesión en la LAN ([docs/PRUEBA_LAN_RUST.md](docs/PRUEBA_LAN_RUST.md)) para decidir si sigue la migración a Rust (secciones 33 y 34). Antes de ella solo se probó con clientes automáticos: faltan personas de verdad, una sola partida de 15 minutos y el navegador con 7 personas.
- Confirmar en una partida con lanzacohetes que la pantalla ya no se congela (sección 17): está corregido y con prueba, falta jugarlo.
- Un carro que pega contra el borde de la orilla del río del Malecón sale lanzado hasta 17 m hacia arriba (física del vehículo en `shared/`, con puerto en Rust).
- Los demás edificios del modelo (restaurantes, comercios y bodegas del Norte y el Central) chocan con cuadrados sin girar: se choca con el aire en sus esquinas y en las terrazas. El recorte de la sección 36 solo quita el lado que tocaba el pabellón.
- Prueba «por defecto la ronda empieza saltando del avión» (`teamMode`): falla cerca de 1 de cada 60, porque mira a los 45 s y a veces la ronda ya terminó y la siguiente empezó en el avión. Mirar solo la primera ronda.
- Prueba "escudo levantado" (`shield`, viene de `main`): falla de vez en cuando porque empieza en un punto al azar y, si cae en el agua, el escudo no cambia la velocidad. Darle un punto fijo en tierra.
- Empalmar las ciclorrutas del Sur y del Norte (unos 8 m de diferencia).
- Mejorar el modelo de la cabina de la Luna del Río (medidas en `docs/ATRACCIONES_MALECON.md`, sección 2.5).
- Botón táctil para cubrirse, y grabar la cobertura en la repetición de la muerte.
- Conectar dos animaciones que aún no se usan: patada a la puerta (en el Carguero ya se abren corriendo, sin la animación) y asomarse en pared alta.

Por probar en el juego a FPS normales:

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
