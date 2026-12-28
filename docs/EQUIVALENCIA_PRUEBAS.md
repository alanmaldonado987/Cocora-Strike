# Dónde quedó cada prueba que usaba `server/`

Con el servidor de Node (etapa 5c del [plan](superpowers/plans/2026-12-25-fase5-corte-node.md)) se fueron también las pruebas que lo corrían. Esta tabla dice, para cada una, qué la reemplazó. Eran 857 pruebas en 113 archivos, al 26-12-2026. Las pruebas borradas están en git hasta el commit `dcc2217`.

| Destino | Pruebas | Qué significa |
| --- | --- | --- |
| **sigue** | 295 | No usaba el servidor, aunque estuviera en un archivo que lo importaba. Se quedó en `test/`, sin ese `import` |
| **partidas** | 383 | Las 80 partidas congeladas de Node, que `cargo test -p cocora-sala --test partidas` repite en Rust comparando el estado y los avisos de cada tick |
| `pruebas::…` | 46 | Una prueba de reglas en Rust, en `rust/cocora-sala/src/pruebas/`. Cubre lo que esas partidas no ejercitan |
| Otra | 133 | Pruebas de `cocora-server` y `cocora-bots`, las `test/rustServidor*.test.js`, o una nota de por qué ya no hace falta |

`vectoresNav` y `vectoresProto` son los datos que Node dejó en git para `cargo test`. `cada_mensaje_se_limpia…` usa los de `vectoresLimpieza`.

## Cómo se comprobó

- **Qué línea usa cada prueba.** Se midió qué líneas de `server/` ejecuta cada `test()` y cuáles de ellas ejecuta también alguna partida congelada. Donde faltaban, se escribió la prueba en Rust. Lo que quedó sin partida ni prueba son salidas defensivas y piezas propias de Node.
- **Si las partidas detectan un cambio.** Se invirtieron una por una 1.028 condiciones de `cocora-sala`. Las partidas detectaron 997 (el 97 %).
- **Las 31 que no detectaron.** Las pruebas de Rust ven 10. Las otras 21 son atajos y guardas, o casos en los que el resultado sale igual.
- **Cada prueba nueva se vio fallar** al romper la regla que cubre.
- **Un error encontrado y corregido.** En Rust, con «fuego amigo» activo, un vehículo atropellaba a los compañeros del conductor. En Node solo los aparta.

## Lo que no cubre nadie

Unas 190 ramas de `cocora-sala` no las recorre ninguna partida ni prueba de Rust. Casi todas son guardas de la forma «si no hay mapa, no hagas nada». Estas sí son reglas, y conviene probarlas si se tocan:

| Dónde | Qué hace |
| --- | --- |
| `bots_conducir.rs` | Un bot que va de pasajero y se baja, y el vehículo averiado que explota al tocar el suelo con un bot al mando |
| `carrera.rs` | Repartir por el mapa saltándose a quien ya se fue |
| `resurgimiento.rs` | El mejor jugador cuando no es el primero de la clasificación |
| `royale.rs` | Rellenar con bots con `autoFillBots` |
| `practica.rs` | Pedir otro carro con todos los pedidos ocupados |
| `drones.rs` | El dron que choca despacio y se apoya en el suelo |

## Prueba por prueba

### adminWeb

| Prueba | Dónde queda |
| --- | --- |
| admin: configuración desde el entorno | `el_panel_se_configura_por_variables` (opciones.rs) |
| admin: IPs y redes permitidas | `a_que_direcciones_se_deja_entrar` (red_local.rs) |
| logBuffer: guarda, pide lo nuevo y limpia | `guarda_las_ultimas_da_lo_nuevo_y_se_limpia` (consola.rs) |
| admin: sin ADMIN_PASSWORD el panel no existe | rustServidorAdmin |
| admin: sin sesión, al login (páginas) o 401 (API) | rustServidorAdmin |
| admin: contraseña incorrecta no entra y se limita por IP | rustServidorAdmin |
| admin: con sesión ve el estado, cambia el registro y sale | rustServidorAdmin |
| admin: IP fuera de la lista permitida | rustServidorAdmin |

### airdrop

| Prueba | Dónde queda |
| --- | --- |
| contenido del paquete: un arma rara y una principal con el cargador lleno, munición y curación | sigue |
| servidor: el avión espera a que alguien aterrice, anuncia la ruta y la caja cae dentro de la zona | partidas |
| servidor: como mucho maxPerMatch paquetes por partida | partidas |

### ambienteCielo

| Prueba | Dónde queda |
| --- | --- |
| archivos GLB horneados de Sol, Luna y Nube existen, son glTF válidos y compactos (< 900 KB) | sigue |
| nubosidad determinista: sanitizeCloudiness, resolveCloudiness("auto") y progresión de presets | sigue |
| VoxelWorld muestra Sol de Día, Luna de Noche y Nubes 3D SIEMPRE con capas concéntricas y nubosidad variable | sigue |
| sala, validación e HTML sincronizan timeOfDay y cloudiness en todos los modos de juego | partidas |
| en calidades bajas el cielo dibuja menos nubes y sin la capa exterior | sigue |

### antitanque

| Prueba | Dónde queda |
| --- | --- |
| Javelin: destruye de uno cualquier vehículo | partidas |
| RPG: moto de uno, Hummer y helicóptero de dos | partidas |
| una granada sigue sin ser un antitanque | partidas |
| misil fijado a un Hummer en marcha: lo alcanza y lo destruye | `pruebas::vehiculos::el_javelin_alcanza_a_un_vehiculo_en_marcha_adelantandose` |
| fijado: entre un vehículo y una persona a su lado, el vehículo; sin vehículo, la persona | sigue |

### armasMirasBalistica

| Prueba | Dónde queda |
| --- | --- |
| balance: TTK al cuerpo por clase dentro de los objetivos | sigue |
| balance: todas las armas de fuego tienen balística, caída de daño y patrón de retroceso | sigue |
| balística: caída de daño lineal entre falloffStart y falloffEnd | sigue |
| balística: la trayectoria es una parábola que cae por debajo de la línea de mira lejos del cero | sigue |
| balística: más lenta cae más y el francotirador cae menos que la pistola a la misma distancia | sigue |
| balística: armas sin velocidad de boca (machete, bots sin compensar) dan un tramo recto | sigue |
| balística: la polilínea es continua y reutiliza el mismo buffer (sin asignar por disparo) | sigue |
| servidor: la caída de daño por distancia reduce el daño de un disparo real | partidas |
| miras: definiciones completas, retículas válidas y botín por cada accesorio | sigue |
| miras: compatibilidad por arma | sigue |
| miras: la mejor mira se monta sola y la tecla de cambio rota entre las que se tienen | sigue |
| miras: FOV al apuntar según los aumentos y el francotirador con dos niveles | sigue |
| miras: el botín de miras es más raro para las ópticas potentes y garantiza una de cada tipo | partidas |
| miras: recogerla la guarda en el inventario de accesorios y no se duplica; práctica las da todas | partidas |
| retroceso: cada arma tiene su carácter (AK sube y deriva a la derecha, M4 más recto, SMG tiembla, sniper un golpe) | sigue |
| retroceso: una ráfaga acumula hasta el tope, se reinicia tras una pausa y fija la recuperación del arma | sigue |
| retroceso: stepRecoilSpring converge, respeta la velocidad de recuperación por arma y no crea objetos | sigue |
| recarga: empieza y termina en el guardamanos, sin saltos, y la escopeta mete cartuchos uno a uno | sigue |

### armasNuevas

| Prueba | Dónde queda |
| --- | --- |
| morteros fuera del juego: ni arma, ni botín, ni modelo, ni proyectil | sigue |
| AK-47 más lenta y con más daño que antes (y sigue siendo distinta de la M4); AWM menos daño y más cadencia | sigue |
| armas nuevas: con su grupo, su balística y su modelo; se recogen y salen en el mapa | partidas |
| armas nuevas: cada una cumple su papel | sigue |
| ráfaga (cliente): un clic suelta todas sus balas aunque se suelte el botón, luego la pausa | sigue |
| ráfaga (servidor): acepta las balas seguidas de la ráfaga, no una quinta, y otra ráfaga tras la pausa | sigue |
| triángulo: tres balas a la misma distancia del centro, una arriba y dos abajo a los lados | sigue |
| servidor: el disparo en triángulo de la pistola rápida gasta tres balas y saca tres trazadoras | partidas |
| servidor: la pistola de ráfagas acepta sus tres balas seguidas | partidas |
| cliente: el clic derecho dispara con la pistola rápida y apunta con las demás; la petición lleva `alt` | sigue |

### armasV1

| Prueba | Dónde queda |
| --- | --- |
| Armas v1: catálogo completo de 7 armas de fuego configurado en slots y botín | sigue |
| Armas v1: construcción 3D, anclajes métricos y reutilización de caché GPU | sigue |
| Armas v1: servidor autoritativo permite recoger, equipar y disparar revólver y rifle M4-T | partidas |

### armor

| Prueba | Dónde queda |
| --- | --- |
| blindaje: solo las balas al cuerpo lo gastan | sigue |
| blindaje: el chaleco del suelo lo sube a 100 y protege el cuerpo en partida | partidas |
| blindaje: hay chalecos repartidos por el mapa y viaja en el snapshot | partidas |
| botín: cambia de sitio entre partidas (no sale de la semilla del mapa) | partidas |

### arsenalCompleto

| Prueba | Dónde queda |
| --- | --- |
| arsenal: cada variante de cada ranura aparece al menos una vez como botín | partidas |
| arsenal: recoger una variante pone su apariencia y un arma blanca cambia los puños | partidas |
| arsenal: las armas pesadas se recogen con munición propia y se recargan de ella | partidas |
| arsenal: lanzar una granada consume una y la explosión daña al enemigo cercano | partidas |
| arsenal: una mina (Claymore) que cae explota cuando un enemigo cruza su sensor | Nadie la suelta en el aire: se planta siempre (`plantClaymore`). Plantada y con su sensor, partidas y `pruebas::explosivos` |
| arsenal: el humo tapa la visión de los bots | partidas |
| arsenal: el tiro parabólico cae en el punto pedido | sigue |
| arsenal: todas las armas y explosivos tienen datos válidos | sigue |
| arsenal: el códec transmite los proyectiles en vuelo | sigue |

### auditoriaPartida

| Prueba | Dónde queda |
| --- | --- |
| quitar un cohete o un Javelin no libera la llama ni la esfera compartidas (bolas de fuego) | sigue |
| volver a la sala suelta el dron y su panel, como al abandonar | sigue |
| el precalentado de la partida dibuja aunque falle el botín o la compilación | sigue |
| ningún mapa se arma al abrir ni en la sala: al pulsar JUGAR o al empezar, con su pantalla de carga | sigue |
| los mapas de empujones y cajas por jugador se vacían al empezar cada partida | sigue |
| al quitar un soldado se libera la textura de huesos de sus esqueletos (cuerpo y guantes) | sigue |
| casas destructibles: los materiales de la plantilla y de los escombros sobreviven al rearmar el mapa | sigue |
| rueda de gestos: cerrarla en el mismo instante en que se abre no deja un oyente de teclas puesto | sigue |
| escaparate de la sala: una sola sombra de contacto compartida por todos los compañeros | sigue |
| servidor: el icono que pide el navegador no da 404 en la consola | sigue |

### avionesV1

| Prueba | Dónde queda |
| --- | --- |
| Aviones v1: AC-130J y CH-47F construyen cabina, bodega, pistones y secuencia de desembarco | sigue |
| Aviones v1: AH-64D Apache siniestrado construye secciones, fragmentos, fuegos y colliders alineados | sigue |
| Aviones v1: GameRoom alterna/selecciona aeronave y ejecuta secuencia sit -> stand -> walk_cabin -> ramp_jump -> skydiving | `pruebas::partidas::sale_el_avion_pedido`; la secuencia del salto, partidas |

### balisticaFase1

| Prueba | Dónde queda |
| --- | --- |
| desenfunde: cada arma tarda en salir, las pesadas más | sigue |
| desenfunde: el servidor marca cuándo queda lista el arma al cambiarla | partidas |
| machete: 45 de daño a las puertas y nada a un tanque | sigue |
| M2 .50: cada tiro erosiona el fragmento de casa y al llegar a 0 cae | partidas |
| RPG-7: crucero a 92 m/s | sigue |

### barcoPisos

| Prueba | Dónde queda |
| --- | --- |
| por la escotilla de proa se baja a los dos pisos y por dentro se llega a la sala de máquinas | sigue |
| por la escotilla de popa se vuelve a subir a la cubierta | sigue |
| de la cubierta al puente de mando por dentro de la torre | sigue |
| una puerta cerrada no deja pasar; abierta, sí | sigue |
| la losa de la cubierta para las balas y las granadas; los pisos tienen techo | sigue |
| todo el botín está de pie en algún piso y hay en la cubierta, abajo y en la torre | sigue |
| explosión bajo cubierta: no toca los contenedores de encima | partidas |
| la malla de los bots une la cubierta con los pisos de abajo y el puente | vectoresNav (cocora-bots) |
| corriendo contra una puerta se abre de una patada; caminando, no | partidas |

### botCrowd

| Prueba | Dónde queda |
| --- | --- |
| multitud: rodea la pared, llega y no zigzaguea | partidas |
| multitud: dos bots de frente se esquivan | partidas |
| multitud: si empujan al bot lejos de su agente, se reubica y sigue | partidas |
| multitud: el agente que no se usó en el tick se quita | vectoresNav (cocora-bots) y partidas |
| bots: con malla, el bot en tierra camina con la multitud y la multitud avanza una vez por tick | partidas |
| multitud: si el bot no avanza (algo que no está en la malla lo frena), avisa para esquivar y replanifica | partidas |
| multitud: un bot fuera de la malla (en un tejado, a 10 m sobre el suelo) no usa la multitud | vectoresNav (cocora-bots) y partidas |
| multitud: si sigue bloqueado tras varios intentos, deja la multitud un rato (ruta de siempre) | partidas |
| multitud: si el agente se queda parado lejos del objetivo (inalcanzable por la malla), usa la ruta de siempre | partidas |
| bigotes con memoria: con los dos lados libres no cambia de lado en cada tick | partidas |

### botNav

| Prueba | Dónde queda |
| --- | --- |
| bots: la ruta rodea la pared en vez de ir recto contra ella | vectoresNav (cocora-bots) y partidas |
| bots: avanza de esquina en esquina y no recalcula sin presupuesto | vectoresNav (cocora-bots) y partidas |
| bots: la geometría de navegación incluye terreno, fincas y cajas, sin puertas ni ventanas | vectoresNav (cocora-bots) y partidas |
| bots: una escalera de 34° entre dos pisos es transitable (no la descarta el filtro de cornisas) | vectoresNav (cocora-bots) y partidas |

### botsMalecon

| Prueba | Dónde queda |
| --- | --- |
| navegación: la llave de la malla lleva el mapa; el Malecón no recibe la del Cocora | vectoresNav (cocora-bots) |
| sala: al empezar en el Malecón se pide y se consulta la malla del Malecón | vectoresNav (cocora-bots) |
| malla del Malecón: sin agua honda, el puente de la boca del caño une las dos orillas | vectoresNav (cocora-bots) |
| bot en el río: nada a la orilla y sale trepando (sin que lo rescaten ni ahogarse) | `pruebas::bots::el_agua_honda_le_quita_la_caida_y_la_tierra_no` y partidas |
| aterrizaje: ningún bot apunta al río, a un caño ni a un puente sobre el agua | partidas |
| bot en el borde de un puente, por fuera de la baranda: vuelve al tablero | `del_borde_del_puente_al_tablero` (bots_agua.rs) |
| bot con sus dos armas principales: no se queda rondando un arma pesada que no puede recoger | partidas |
| bot con una ranura principal libre: sí va por el arma pesada | partidas |
| bot sin camino a un botín: desiste y sigue su paseo | partidas |
| bot con varios botines sin camino en el mismo sitio: tras desistir de uno se aleja, no los prueba todos | partidas |
| bot que persigue algo que no alcanza: el reloj de la paciencia no se detiene mientras esquiva | partidas |
| bot a pie hacia un carro al que no llega: desiste, no insiste contra el muro | partidas |
| aterrizaje: ningún bot cae en un recinto cerrado, del que no sale o le cuesta | partidas |
| bot al volante que no avanza: se baja en vez de mecerse contra el obstáculo | partidas |
| bot al volante con el río delante: frena, no se tira | `pruebas::bots::al_volante_con_el_rio_delante_frena_y_no_se_tira` |
| bot al volante con el río a un costado: no acelera hacia un roce que lo tire al agua | `pruebas::bots::al_volante_con_el_rio_delante_frena_y_no_se_tira` |
| bots en el Malecón: 40 s de paseo sin tirarse al río ni atascarse | partidas |

### bulletSim

| Prueba | Dónde queda |
| --- | --- |
| pool: capacidad fija, arrays planos y suelta en O(1) sin perder ninguna | sigue |
| tiempo de vuelo: la bala recorre su alcance en alcance / v₀ y cae como la parábola | sigue |
| barrido: una pared de 6 cm entre dos ticks no se atraviesa (sin "tunneling") | sigue |
| perforación: vidrio, contraventana y puerta según penPower, y un solo salto | sigue |
| contenedor: ninguna bala lo atraviesa, ni la M2 | sigue |
| en vuelo: a 200 m la bala tarda unos ticks y el daño llega al caer, no al disparar | partidas |
| compensación de latencia en vuelo: el blanco se prueba donde lo veía el tirador, más el vuelo | partidas |
| a quemarropa no hay retraso: el primer tick se resuelve al disparar | partidas |

### cargaMapa

| Prueba | Dónde queda |
| --- | --- |
| quien avisa que carga el mapa deja el avión quieto hasta su MAP_READY | `pruebas::partidas::el_avion_espera_a_quien_arma_el_mapa` |
| sin aviso de carga (cliente viejo, pruebas) la partida no espera; quien se va o tarda de más tampoco retiene | `pruebas::partidas::no_se_espera_a_quien_no_avisa_se_fue_o_tarda_de_mas` |

### civilVehicles

| Prueba | Dónde queda |
| --- | --- |
| Vehículos civiles: 8 modelos Meshy empaquetados localmente y presentes en catálogo | sigue |
| Vehículos civiles: ruedas, dirección y puertas laterales door_left/door_right con bisagra | sigue |
| Vehículos civiles: spawns en Gran Malecón, daño por balas, chispas, humo < 30 % y explosión con impulso | partidas |

### clientErrors

| Prueba | Dónde queda |
| --- | --- |
| errorLog: avisa excepciones, promesas y console.error con lo que se estaba haciendo | sigue |
| errorLog: un error en cada fotograma no inunda: se manda otra vez cada 30 s, con la cuenta | sigue |
| errorLog: avisa si el juego se congela, pero no en segundo plano | sigue |
| errorLog: al volver a entrar avisa del cierre de golpe, y no si se salió bien ni si hay otra pestaña abierta | sigue |
| shortStack: quita el servidor, la versión y la consulta | sigue |
| sanitizeClientError: limpia lo que va a la terminal y descarta lo desconocido | rustServidorRegistro |
| servidor: guarda el aviso en logs/, con tope por dirección, y también sus propios errores | rustServidorRegistro |
| errorLog: el informe de partida no se descarta por repetido ni por el tope de avisos de la página | sigue |
| servidor: el informe de partida sale como MEDIDA y las clases desconocidas se siguen rechazando | rustServidorRegistro |

### connections

| Prueba | Dónde queda |
| --- | --- |
| fichas: al azar; la usada vale hasta que se confirma la nueva o pasa el plazo, y ninguna otra | `la_usada_vale_hasta_que_se_confirma…` (fichas.rs) |
| corte de red en partida: quien vuelve con su ficha sigue siendo el mismo jugador, vivo y con sus cosas | rustServidor |
| ficha gastada, robada a medias o inventada: entra como uno nuevo | rustServidor |
| la respuesta al volver se pierde con otro corte: la misma ficha vale otra vez, y nunca hay dos sockets en un cuerpo | rustServidor |
| la ficha anterior deja de valer al pasar el plazo aunque nadie confirme la nueva | rustServidor |
| la partida acabó: quien vuelve recibe el mismo final, con su número de partida (Battle Royale y Equipos) | rustServidor |
| el servidor aún no notó el corte: el socket nuevo toma el jugador y el viejo se cierra | rustServidor |
| sin volver a tiempo, el jugador sale; y cerrar la página a propósito lo saca ya | rustServidor |
| quien no entró en la sala no recibe la partida, y una conexión nueva no repite la sala a todos | rustServidor |
| tope de jugadores: el que sobra recibe «sala llena» y no entra | rustServidor |
| mapa por adelantado: el armado por pasos en la sala es el mismo que el de empezar, y la partida lo usa | rustServidorPartidas |

### contenedores

| Prueba | Dónde queda |
| --- | --- |
| hay pilas de 1, 2 y 3 y los tres pisos quedan uno sobre otro | sigue |
| las nueve marcas se reparten y dos vecinos no repiten color | sigue |
| ningún contenedor se mete en otro ni en un punto de salida | sigue |
| a cada pila de 2 o 3 se sube desde una vecina un piso más baja | sigue |
| con W + Espacio se trepa de la cubierta al primer piso, y de ahí al segundo y al tercero | sigue |
| se entra caminando en los abiertos, adentro no se atraviesa el techo y en los cerrados no se entra | sigue |
| al destruir uno, los de arriba bajan un piso, también para las balas | sigue |
| un C4 pegado lo destruye; un cohete no, dos sí; lejos no le pasa nada | partidas |
| quien está encima cae con ellos y quien está adentro, debajo, muere aplastado | `pruebas::vehiculos::el_de_arriba_cae_con_los_contenedores_y_el_de_abajo_muere_aplastado` |
| el botín no queda flotando ni encerrado cuando la pila cambia | partidas |
| cada partida empieza con todos enteros | partidas |
| cada pila de 3 tiene pegada una de 2, y esa una de 1 que da a un pasillo; una explosión abajo tumba toda la columna | sigue |
| entre bloques quedan pasillos de 2,5 m o más, y las escotillas y las grúas, libres | sigue |

### cover

| Prueba | Dónde queda |
| --- | --- |
| cobertura baja: junto a un muro de 1 m la tecla agacha al jugador pegado a él | sigue |
| cobertura baja: la caja de impacto es menor que de pie y agachado, y no asoma sobre el muro | partidas |
| asomarse por encima al apuntar expone la cabeza; al soltar vuelve a cubrirse | partidas |
| esquina de cobertura baja: al apuntar se asoma por el lado y solo la cabeza sale del borde | `pruebas::personas::asomado_por_la_esquina_solo_le_dan_en_lo_que_sale_del_borde` |
| muro curvo de bloques sueltos (Gran Malecón): los huecos entre bloques no son esquinas | sigue |
| pared alta: se recuesta de pie y en la esquina se inclina sin exponer todo el cuerpo | `pruebas::personas::asomado_por_la_esquina_solo_le_dan_en_lo_que_sale_del_borde` y partidas |
| columna: se apoya y se asoma hacia donde mira | sigue |
| sin nada cerca la tecla no hace nada; saltar o pulsarla otra vez sale de la cobertura | sigue |
| alejarse del obstáculo sale de la cobertura | sigue |
| la cobertura viaja empaquetada en el snapshot y en la reconciliación | sigue |
| códec: la cobertura que decide el servidor llega a los demás en el tick | partidas |

### crate

| Prueba | Dónde queda |
| --- | --- |
| caja al morir: armas con su cargador, munición, curación y explosivos | sigue |
| tomar un arma: la desbloquea con su cargador y la equipa si solo había machete | sigue |
| arma repetida: su munición pasa a la reserva; tomar todo deja lo que no cabe | sigue |
| servidor: al morir suelta una caja con todo y el otro jugador la saquea | partidas |

### crateTakeSanitizer

| Prueba | Dónde queda |
| --- | --- |
| crate_take: acepta un índice o "all" y rechaza lo demás | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| todo mensaje del cliente que lleva datos tiene saneador (si no, el servidor recibe undefined) | `todo_mensaje_se_atiende_con_su_limite_su_destino_y_su_limpieza` (limpieza.rs) |
| caja: elegir un arma de la misma ranura con otra variante la cambia por la tuya (y "todo" solo da munición) | sigue |

### desktopServer

| Prueba | Dónde queda |
| --- | --- |
| servidor: valores inválidos vuelven a los de fábrica | se quitó con la ventana del servidor |
| servidor: validación de lo escrito en el panel | se quitó con la ventana del servidor |
| servidor: guardar y leer el archivo | se quitó con la ventana del servidor |
| servidor: variables de entorno para server/index.js | se quitó con la ventana del servidor |
| servidor: el instalador lleva el ejecutable de Rust y todo lo que ese sirve | `desktopClient` (ahora solo se empaqueta el cliente) |
| servidor: direcciones para compartir según el acceso | `las_direcciones_para_compartir` (admin.rs) |
| servidor: las IP de adaptadores virtuales van al final y marcadas | `primero_las_que_sirven_a_otro_equipo` (red_local.rs) |

### devConsole

| Prueba | Dónde queda |
| --- | --- |
| consola: entiende helicóptero, carro y moto (con su tipo) y rechaza lo desconocido | sigue |
| consola: en práctica el vehículo aparece delante del jugador y se puede usar; fuera de práctica no | partidas |
| consola: en el Gran Malecón el helicóptero aparece delante aunque se esté lejos del centro (vuela por todo el mapa) | partidas |
| consola: «subir» monta de una vez e «ir» lleva a un lugar del Gran Malecón | sigue |

### downed

| Prueba | Dónde queda |
| --- | --- |
| sin vida y con un compañero en pie queda abatido: suelta el arma y no muere | partidas |
| remate a tiros: tras la gracia inicial, la baja es de quien remata | partidas |
| se desangra al acabar el tiempo, que no corre mientras lo reviven | partidas |
| si cae el último en pie, mueren los abatidos y termina la ronda | partidas |
| sin la opción «Revivir» se muere directamente, como antes | partidas |
| abatido solo se arrastra: sin correr, saltar ni levantarse | partidas |
| un bot abatido se arrastra hacia su compañero y no dispara | partidas |
| hitbox: el abatido tiene su cuerpo a gatas, no el de uno tumbado | partidas |

### drones

| Prueba | Dónde queda |
| --- | --- |
| drones: J despliega el Atlas guardado (se gasta) y entra a su cámara; otra vez J sale | partidas |
| drones: el Atlas estrellado rápido contra un personaje lo daña y se pierde | `pruebas::drones::el_atlas_contra_una_persona_la_golpea_y_se_pierde` |
| drones: el Atlas estrellado contra una casa la daña (la onda arranca fragmentos) | partidas |
| drones: se derriba a tiros (balas contra su esfera) y se avisa | `pruebas::drones::una_bala_da_en_su_esfera_menos_la_del_dueno_y_derribarlo_se_avisa` |
| drones: el Halcón trae 4 misiles, 2 GBU-12 y 2 BT-500; gastadas todas se retira; uno a la vez | partidas |
| drones: el misil del Halcón cae donde marca el láser | partidas |
| drones: cada baja da el Halcón (modo TEST) y los 3 regalos del árbol traen drones | partidas |
| drones: el Javelin fija un dron ajeno y lo derriba (el Atlas de un misil, el Halcón de dos) | `pruebas::drones::el_javelin_fija_un_dron_ajeno_y_lo_derriba_el_halcon_con_dos` |
| drones: la Claymore los trata como a los jugadores (cono delante y rebufo cerca), no con la onda entera | `pruebas::drones::la_claymore_les_da_adelante_y_muy_cerca_no_con_la_onda_entera` |

### emotePendingStops

| Prueba | Dónde queda |
| --- | --- |
| curarse, recargar y recibir un golpe quitan el baile pedido en espera | partidas |
| empezar la partida y volver a la sala quitan el baile pedido en espera | partidas |
| disparar, el dron, el detonador, subirse y reanimar miran también el baile pedido | Lee código de `server/`. Lo que hace, partidas |
| modo Equipos: una ronda nueva quita el baile en curso y el pedido en espera | partidas |

### emotes

| Prueba | Dónde queda |
| --- | --- |
| gestos: lista válida y lectura del campo de red | sigue |
| gestos: el validador acepta un id corto o null y rechaza lo demás | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| gestos: empezar uno lo publica y repetirlo cambia el valor | partidas |
| gestos: no se puede bailar en el aire ni nadando | partidas |
| gestos: moverse, recibir daño o disparar lo cortan; los de una vez terminan solos | partidas |
| gestos: el campo viaja por el códec del tick y llega al cambiar | partidas |
| gestos: en la sala de espera se baila y toda la sala lo recibe; al empezar la partida se limpia | partidas |

### emotesCoexistencia

| Prueba | Dónde queda |
| --- | --- |
| emoteBlocker: de pie, quieto y con las manos libres se puede bailar; cada acción lo impide con su motivo | sigue |
| servidor: curándose, recargando, reanimando, emplazado o con un dron el baile se rechaza (no corta la curación) | partidas |
| servidor: curarse, recargar, reanimar, subirse a un vehículo o el detonador cortan el baile en curso | partidas |
| servidor: el detonador y subirse al vehículo cortan el baile al pedirse | Lee código de `server/`. Lo que hace, partidas |
| cliente: la misma regla (emoteBlocker) y cada acción con las manos llama a interruptEmote | sigue |
| cliente: cortar el baile disparando no vuelve a sacar el arma (dispara ya); al terminar o moverse sí | sigue |
| capas del soldado: bailando se apagan las procedurales y vuelven con su fundido al terminar | sigue |
| soldierAvatar: cada capa procedural pasa por emoteLayers y el arma se guarda bailando | sigue |

### emoteSync

| Prueba | Dónde queda |
| --- | --- |
| servidor, cola atrasada: se pidió de pie tras agacharse; con 30 pasos en cola (más de 200 ms) el baile empieza al simular el paso | partidas |
| servidor: si al llegar al paso algo lo impide, se descarta una vez (no se reintenta); el tope de seguridad lo quita | partidas |
| servidor: paso ya simulado y nada lo impide, empieza ya; impedido, rechazado ya; cliente sin seq, la espera corta de antes | partidas |
| servidor: pedido al soltar W corriendo (aún frenando en ese paso), espera a que pare y no empieza para cortarse | partidas |
| cliente: canEmote no deja empezar moviéndose (estado predicho); el menú sí se abre | sigue |
| cliente: pedido al soltar W (aún frenando) no se pierde: espera y empieza al parar | sigue |
| validación: seq entero opcional | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| emoteServerVerdict: confirma con un valor nuevo; rechaza solo cuando el servidor pasó del paso en dos snapshots | sigue |
| cliente: manda su último paso; con la vuelta lenta no corta, y rechazado lo corta al pasar el servidor de ese paso | sigue |
| cliente: confirmado sigue bailando aunque pase tiempo; si el servidor lo corta, se corta sin volver a avisar | sigue |
| cliente: la petición lleva el seq a la red y cada snapshot pasa lastSeq | sigue |

### explosivesEnvironment

| Prueba | Dónde queda |
| --- | --- |
| explosivos: una granada a 5 m rompe la puerta | partidas |
| explosivos: una granada lejos (12 m) no toca la puerta | partidas |
| fuego: el molotov que estalla en alto quema igual en el suelo y quien sale sigue ardiendo | partidas |
| fuego: quema las puertas de madera que toca | partidas |

### fincasDestructibles

| Prueba | Dónde queda |
| --- | --- |
| casas horneadas (npm run casas): registradas como modelo, con proxy de colisión y tipo destructible | sigue |
| el mapa levanta las fincas destructibles con fragmentos y puertas del juego | sigue |
| cada casa trae botín propio dentro, sobre su piso y sin nada encima | sigue |
| las balas no dañan la estructura de una casa (solo agujeros); las explosiones sí la derrumban | partidas |
| ventanas de las casas: vidrio y contraventanas por vano, se abren con E y se rompen cada una por su lado | partidas |
| fractureTriangles reparte con la cuadrícula del tipo de casa | sigue |

### fruitTrees

| Prueba | Dónde queda |
| --- | --- |
| frutas: solo la uva de playa da racimos, 3 por árbol, colgando al alcance de la mano | partidas |
| frutas: comer cura y gasta el racimo; vuelve a crecer; de lejos no se alcanza; derribado ya no da | `pruebas::personas::la_fruta_cura_se_acaba_y_vuelve_a_crecer_racimo_a_racimo` y partidas |

### gameRoom

| Prueba | Dónde queda |
| --- | --- |
| GameRoom: una partida con bots corre sin errores y respeta invariantes | partidas |
| GameRoom: cae el último humano y quedan bots: la partida termina ya (no espera a que los bots acaben) | partidas |
| GameRoom: volver a la sala es abandonar; si sale el último humano, la partida termina y la sala vuelve | partidas |
| GameRoom: con otro humano en pie la partida sigue; cuando cae el último, termina | partidas |
| GameRoom: si el último humano en pie se desconecta y los demás ya salieron, la partida termina | partidas |
| GameRoom: si el último que miraba se desconecta y los demás ya esperan en la sala, la partida termina | partidas |
| GameRoom: alguien sale de la sala de espera y los demás siguen en ella | partidas |
| GameRoom: en la sala los gestos terminan solos (los de bucle tras unas vueltas) y se avisa a la sala | partidas |
| GameRoom: eliminado y en la sala con la partida de otro en curso, el gesto se baila en la sala | partidas |
| GameRoom: entrar al lobby limpia y recorta el apodo | partidas |

### giftLoot

| Prueba | Dónde queda |
| --- | --- |
| hay muchos regalos, todos con arma y nunca solo con miras | partidas |
| modo Equipos: hay regalos dentro de la zona de combate | partidas |

### grenade

| Prueba | Dónde queda |
| --- | --- |
| granada: qué explosivos se cocinan (mecha y rebote) y cuánto queda de mecha | sigue |
| granada: lanzada en llano vuela, rebota y queda quieta sobre el suelo (no patina) | sigue |
| granada: misma entrada => misma trayectoria (paso fijo) | sigue |
| granada: rebota contra una pared en vez de atravesarla | sigue |
| sala: cocinar adelanta la espoleta; sin cocinar dura la mecha completa | partidas |
| sala: cocinarla de más explota en la mano y hiere a quien la lanzó | partidas |
| sala: la granada rebota y queda quieta antes de explotar (física compartida) | partidas |
| sala: el tiro parabólico de los bots deja la granada cerca del objetivo | partidas |
| sala: en la partida libre se empieza con granadas de fragmentación; en una normal, sin explosivos | partidas |

### gunGame

| Prueba | Dónde queda |
| --- | --- |
| carrera de armas: el orden tiene todas las armas menos el Javelin, sin repetir, y el machete al final | sigue |
| carrera de armas: solo gana una baja con el machete en el último nivel | sigue |
| carrera de armas: clasificación por nivel, bajas y menos muertes | sigue |
| carrera de armas: empieza en un escenario, sin bandos, con la primera arma y sin botín | partidas |
| carrera de armas: una baja sube al arma siguiente ya mismo, sin caja del muerto | partidas |
| carrera de armas: muerte propia no sube a nadie y se reaparece con el arma del nivel | partidas |
| carrera de armas: la baja con el machete en el último nivel gana la partida | partidas |
| carrera de armas: al acabar el tiempo gana quien va más adelante | partidas |
| carrera de armas: no se puede soltar el arma del nivel | partidas |
| carrera de armas: un bot sin enemigos a la vista va a por el más cercano (sin bandos) | partidas |
| carrera de armas: la configuración llega saneada desde el cliente | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |

### healDuration

| Prueba | Dónde queda |
| --- | --- |
| duración por objeto: la venda 3 s, el botiquín 4 s (y el respaldo para lo desconocido) | sigue |
| servidor: healingUntil y el durationMs de HEAL_STARTED según el objeto; lento toda la curación; cancelar | partidas |
| bots: se curan con la misma duración por objeto | partidas |
| la historia se reparte sin prisa en la duración nueva: ninguna fase demasiado corta ni demasiado larga | sigue |
| servidor: si la curación acaba sin efecto (vida ya llena), avisa HEAL_CANCELLED para que el cliente no siga lento | `pruebas::personas::una_cura_que_acaba_con_la_vida_llena_avisa_que_se_cancelo` |

### healEnd

| Prueba | Dónde queda |
| --- | --- |
| healEndVerdict: solo un valor nuevo decide; vacío, el mismo o desconocido no | sigue |
| remoteHealDone: con healEnd manda el servidor; sin él, la deducción de siempre | sigue |
| servidor: healEnd "done#n" al curar, "cancel#n" al cortar, al morir curándose y al acabar sin efecto | partidas |
| modo Equipos: curándose al empezar una ronda nueva, healEnd dice "cancel#n" | partidas |
| códec: healEnd es un campo frío y llega al cambiar (y se conserva entre fotogramas) | partidas |
| remoteAvatarState: lo dibujado curándose guarda el healEnd de entonces; al acabar decide healEnd; un "curó" tardío corrige | sigue |
| network.js usa remoteAvatarState para la curación de los demás | sigue |
| applyRemoteHealDrawn no crea objetos por fotograma: devuelve siempre el mismo | sigue |

### heavyArming

| Prueba | Dónde queda |
| --- | --- |
| config: distancias de armado de la espoleta (m) para el RPG-7 y el Javelin | sigue |
| RPG-7: contra una pared a 2 m no se arma (fallido); a 12 m estalla | partidas |
| el Javelin sigue siendo coherente: se arma después del lanzamiento suave | sigue |
| parábola con espoleta de 4,5 m: los primeros metros (hasta armarse) despejados, o "sin espacio" | sigue |

### heavyFlight

| Prueba | Dónde queda |
| --- | --- |
| RPG-7: sale lento del tubo, enciende el motor y acelera hasta crucero; la distancia es continua | sigue |
| RPG-7: el punto de la trayectoria sigue la mira más la caída de la gravedad | sigue |
| servidor: el cohete sigue la curva del motor a cualquier paso (mismo punto con pasos de 1/20 y 1/60 s) | partidas |
| servidor: el Javelin sale despacio y cae un poco antes de encender; después sube | partidas |

### helicopter

| Prueba | Dónde queda |
| --- | --- |
| helicóptero: 4 plazas; solo el piloto no dispara; arcos de las bancas | sigue |
| helipuertos despejados (semillas 7, 12345, 99; con y sin práctica) | partidas |

### helicopterCombat

| Prueba | Dónde queda |
| --- | --- |
| balas ×1 y explosivo ×2 al helicóptero | `pruebas::vehiculos::en_la_cabina_del_helicoptero_solo_se_expone_quien_dispara` y partidas |
| ocupantes de las bancas reciben tiros directos | partidas |
| Javelin fijado sobre un helicóptero lo persigue y lo alcanza | partidas |
| derribado con 3 pasajeros: mueren todos y las bajas son del atacante | partidas |
| cabina del helicóptero: el piloto está protegido; el copiloto que dispara, expuesto | partidas |

### helicopterServer

| Prueba | Dónde queda |
| --- | --- |
| el piloto se baja en vuelo: cae, se daña y no queda flotando | partidas |
| bajar a 40 m: el jugador cae en skydiving y puede abrir paracaídas; a 2 m sale en tierra | partidas |
| destruido en el aire cae y explota al tocar el suelo | partidas |
| rotor viaja en el snapshot y un helicóptero en vuelo no cuesta más que un vehículo de tierra en marcha | partidas |

### hitbox

| Prueba | Dónde queda |
| --- | --- |
| de pie: cabeza, pecho, estómago y piernas en su sitio, y al lado no hay nada | sigue |
| agachado se le da en la cara (antes pasaba por encima) y acostado, de la cabeza a los pies | sigue |
| el cuerpo gira con el jugador y el rayo acaba en el blanco | sigue |
| rayo contra cápsula: de lado, por la punta, a lo largo, desde dentro y hacia atrás | sigue |
| la misma caja para todos los personajes: la postura no mira quién es | sigue |
| daño por zona: brazos y piernas menos, el abdomen algo menos que el pecho, cabeza según el arma; AWM en la cabeza, de un tiro | sigue |
| en la partida: cada zona quita lo suyo y un tiro al lado no quita nada | partidas |
| rebobinado: cuenta la postura y el giro que tenía cuando se le disparó | partidas |
| puntería: quieto < andando < corriendo < saltando; agachado y apuntando mejor; el subfusil se mueve mejor | sigue |

### hostAndSkins

| Prueba | Dónde queda |
| --- | --- |
| sala: el primer humano es el anfitrión y el cargo pasa al siguiente si se va | partidas |
| sala: tras el fin de partida se vuelve solo al lobby | partidas |
| apariencia: el saneado acepta solo variantes del catálogo | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| apariencia: la elección de cada jugador llega a los demás en el world_tick | partidas |
| sala: con 2 humanos ya no hay cuenta atrás automática (solo el anfitrión inicia) | partidas |

### inputQueue

| Prueba | Dónde queda |
| --- | --- |
| cola de entradas: los pasos se encolan y el tick consume 3 por tick (50 ms) | partidas |
| cola de entradas: un cliente que envía de más no avanza más rápido que el tiempo real | `pruebas::personas::los_pasos_repetidos_se_ignoran_y_los_que_sobran_se_botan` |
| cola de entradas: un paquete que llega tarde se recupera sin perder pasos | partidas |
| cola de entradas: pasos repetidos o fuera de orden se ignoran y la ruta x/y/z ya no mueve al jugador | `pruebas::personas::los_pasos_repetidos_se_ignoran_y_los_que_sobran_se_botan` |
| tick programado: un error dentro del tick no detiene la sala | `un_panico_queda_en_el_registro` (registro.rs) |
| cola de entradas: a 4 FPS con el Wi-Fi juntando 4 fotogramas (60 pasos) no se pierde ninguno | partidas |
| cola de entradas: enviando al doble durante 5 s no se consumen más de 4 pasos por tick | `pruebas::personas::quien_manda_el_doble_no_gasta_mas_de_cuatro_pasos_por_tick` |
| cola de entradas: atascar y soltar a ráfagas una y otra vez no da más velocidad media que el tiempo real | partidas |

### integracionEstructuras

| Prueba | Dónde queda |
| --- | --- |
| C4 pegado al tablero de un puente: si cae el tramo (onda que no lo alcanza), baja al piso de abajo | `pruebas::explosivos::con_una_carga_pegada_la_ranura_cerrada_se_abre_otra_vez_con_el_c4` y partidas |
| C4 pegado a un muro de finca: al romperse ese fragmento cae al suelo; en otro muro entero no se mueve | partidas |
| Javelin que alcanza un dron antes de armar la espoleta: tiro fallido, el dron no pierde vida | `pruebas::drones::un_javelin_que_lo_alcanza_sin_armarse_no_le_hace_nada` |
| mortero contra una finca: fallido (sin armar) no la toca; armado le arranca fragmentos como las demás explosiones | partidas |
| C4 pegado a una puerta: al abrirla cae al piso; en una puerta cerrada no se mueve | partidas |

### interactServer

| Prueba | Dónde queda |
| --- | --- |
| puerta: el aviso dice quién la movió (y un golpe que la rompe no dice nadie) | partidas |
| vehículo volcado: cada empujón aceptado dice quién empuja y si ya quedó derecho; lejos, nada | partidas |
| recoger: los demás saben si fue con E (manual) o al pasar por encima | partidas |
| dron: el snapshot dice quién maneja uno (campo frío) y llega al cliente | partidas |
| dron: el campo se limpia al derribarlo y en una partida nueva | partidas |

### javelin

| Prueba | Dónde queda |
| --- | --- |
| javelin: sin blanco fijado no dispara (ni gasta el misil) | partidas |
| javelin: fijado a un jugador, sube, cae desde arriba y lo alcanza | partidas |
| javelin: el fijado tarda ~1.4 s con el blanco en el centro y se pierde al soltar la mira | sigue |

### jugadorAusente

| Prueba | Dónde queda |
| --- | --- |
| conductor sin conexión: el vehículo rueda, frena y, parado, no atropella a nadie | partidas |
| piloto sin conexión: el helicóptero frena, baja y se posa sin daño, con el pasajero dentro | partidas |
| sin conexión en caída libre: cae, se le abre el paracaídas solo y llega al suelo sin daño | partidas |
| sin conexión corriendo, saltando o nadando: se para, cae y flota; agachado sigue agachado | partidas |
| en el avión sin conexión: salta al final de la ruta, como siempre, y aterriza | partidas |
| conductor que calla con el socket abierto: a los 2 s el coche rueda y frena; con su primer paso lo conduce otra vez | partidas |
| piloto que calla: el helicóptero se posa sin daño | partidas |
| quien cae y calla: baja con su paracaídas; al volver siguen sus pasos, sin adelantarse ni cambiar el paracaídas | `pruebas::personas::quien_calla_en_el_aire_baja_y_al_volver_no_cierra_el_paracaidas` |
| callar no cambia nada a quien está de pie, va de pasajero, aún carga la partida o mira | partidas |
| el silencio se cuenta desde que se vuelve o empieza la ronda, no desde antes | partidas |
| en la sala, el anfitrión sin conexión recupera el mando al volver | `pruebas::partidas::el_anfitrion_que_vuelve_recupera_el_mando` |
| todos sin conexión en la sala: manda el primero que vuelve o entra, hasta que vuelva el anfitrión | `pruebas::partidas::con_todos_sin_red_manda_el_primero_que_vuelve_o_entra` |
| la partida acaba (o se vuelve a la sala) con el anfitrión sin conexión: el mando pasa a quien está | partidas |

### lagCompensation

| Prueba | Dónde queda |
| --- | --- |
| positionAt interpola el historial y usa la posición actual si no hay datos | partidas |
| resolveRewindTime acota el rebobinado | partidas |
| player_shoot conserva viewTime solo si es un número finito | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| un disparo acierta donde el tirador vio al objetivo, no donde está ahora | partidas |

### loadout

| Prueba | Dónde queda |
| --- | --- |
| loadout: el saneado acepta solo valores del catálogo (personaje y paracaídas) | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| loadout: todos aparecen con el machete y personaje + paracaídas viajan en el world_tick | partidas |
| loadout: un bot no puede cambiarse el equipo y fuera de la sala no se reenvía el estado | partidas |

### lobbyChat

| Prueba | Dónde queda |
| --- | --- |
| chat: el texto se limpia, se recorta y lo vacío no se envía | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| chat: el mensaje llega a todos, se guarda y quien entra recibe el historial | partidas |
| chat: en una partida de Equipos lo de quien juega es solo para su bando (ni enemigos, ni historial) | partidas |
| chat: la línea escapa el HTML y marca el mensaje propio | sigue |

### localLaunch

| Prueba | Dónde queda |
| --- | --- |
| granadas: la salida prevista es la misma que la del servidor (posición, velocidad y gravedad) | partidas |
| cohete del RPG-7: la salida prevista es la del servidor (0.9 m por delante del ojo, recto, poca gravedad) | partidas |
| fantasma: sale exactamente de la mano y en CONVERGE_S ya va por la trayectoria del servidor, sin saltos | sigue |
| entrega en el tiempo: con retardo de interpolación de 0.08, 0.1 y 0.25 s nunca se frena en seco ni va atrás | sigue |
| edad sobre la trayectoria: el punto de t segundos se reconoce como t | sigue |
| emparejar: el proyectil nuevo del mismo tipo cerca de la trayectoria y a tiempo; otro tipo, lejos o tarde no | sigue |
| edad del proyectil del servidor: la del instante dibujado (con el retardo), no la de cuando llegó | sigue |

### maleconAttractions

| Prueba | Dónde queda |
| --- | --- |
| validación: el puente levadizo acepta subir/bajar desde la caseta y nada más | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| puente levadizo: mando con aviso, sube, se queda arriba y baja solo tras un rato (o desde la caseta) | sigue |
| puente levadizo en la partida: se maneja desde la caseta, cierra el paso, quien está encima cae y vuelve a bajar | partidas |
| Luna del Río: las cabinas pasan por encima de la losa y la losa es piso | sigue |
| Luna del Río: camina hasta la puerta, entra sin saltos y la puerta se abre y se cierra | partidas |
| Luna del Río: adentro se mueve entre las paredes, se sienta, se levanta y no cae | partidas |
| Luna del Río: la repetición del cliente da el mismo lugar dentro de la cabina | partidas |
| Luna del Río: da la vuelta, en lo alto no se baja y abajo sale caminando a la losa | partidas |
| Luna del Río: caben dos por cabina, cada uno en su puesto | partidas |
| Luna del Río: al morir o reaparecer ya no sigue pegado a la cabina | `pruebas::partidas::quien_muere_en_la_luna_del_rio_se_suelta_de_la_cabina` |

### maleconMap

| Prueba | Dónde queda |
| --- | --- |
| Gran Malecón: 3 mapas independientes empaquetados localmente (Sur, Central y Norte) | sigue |
| Gran Malecón: física compartida, barandas, río Magdalena y vegetación en cada sector | sigue |
| Gran Malecón Norte: selector en lobby, destrucción por explosivos, atracciones interactivas y Modo Noche | partidas |
| Malecón Sur: paseo ribereño ensanchado y Calle 72 sin paredes invisibles (mismo trazado que dibuja el cliente) | sigue |
| Malecón Sur: Calle 72 → Campiña (fijo) → batiente que se levanta → rotonda de la Aleta del Tiburón | sigue |
| Gran Malecón unido: los 3 sectores en un mapa, con la avenida, el río y las barandas empalmados | sigue |
| Malecón Sur: los caños serpentean tierra adentro y entre ellos hay una zona industrial con bodegas a las que se entra | sigue |
| Gran Malecón unido: los tres brazos llegan con agua al límite del mapa, con orillas irregulares y sin nada sólido adentro | sigue |
| Malecón Sur: brazo de la Campiña, tierra nueva al sur de la Aleta con bosque, vías y parqueadero | sigue |
| Malecón Sur: plaza entre la Campiña y la Calle 72, y las dos salidas de la rotonda hacia la ciudad | sigue |
| Malecón Sur: lado ciudad entre la Calle 69 y la 72 (construcción, bodegas, oficinas, contenedores y parque) | sigue |
| Gran Malecón unido: la urbanización del Norte corrida tierra adentro, con árboles y la malla junto a la avenida | sigue |
| Gran Malecón unido: la zona segura arranca por fuera de todo el mapa y sus centros quedan sobre el malecón | sigue |
| Gran Malecón unido: del lado ciudad no se puede pasar del límite (los edificios del fondo son solo decorado) | sigue |
| Gran Malecón unido: el helicóptero tampoco pasa del límite del lado ciudad | sigue |
| Gran Malecón unido: comercios y bodegas del Central al fondo; extremos cerrados con pared y choques | sigue |
| Gran Malecón unido: en la avenida, del lado del río los carros suben (hacia el Central) y del lado ciudad bajan | sigue |
| Gran Malecón unido: los rayos (cámara, disparos, visión) no chocan con el borde del Cocora (±317) dentro del mapa | sigue |
| Gran Malecón unido: nadando se sale del río trepando el muro, de los caños, y se avanza aunque la corriente arrastre | sigue |
| Gran Malecón: palmas y mangles en zigzag (no en fila recta), con la colisión donde se dibujan | sigue |
| Gran Malecón unido: por los puentes se corre, se desliza y los carros pasan (no es «agua») | sigue |
| Gran Malecón unido: las patas del arco de la Aleta del Tiburón no se atraviesan | sigue |
| Gran Malecón unido: el bowl del skatepark es hundido de verdad (se baja caminando) y sus módulos se pisan | sigue |
| Malecón Sur: puente levadizo del modelo GLB: patas del pórtico y caseta con colisión, calzada libre | sigue |
| Gran Malecón unido: la baranda del río no se atraviesa (ni en los miradores), las montañas de arena se suben y no hay árboles en la zona industrial | sigue |
| Gran Malecón unido: las partes que se mueven chocan donde se dibujan (chocones, sillas, barco, tablero levantado, rueda y carrusel) | sigue |

### mapaColisiones

| Prueba | Dónde queda |
| --- | --- |
| SpatialExclusionGrid: un registro grande (puente) se encuentra desde cualquier punto de su radio | sigue |
| puentes: la tierra donde empieza el tablero está a su altura (sin escalón ni rampa) y el tablero va sobre el agua | sigue |
| puentes: se cruzan caminando de una orilla a la otra, sin caer al agua | sigue |
| puentes: en el cruce angosto el río se estrecha para que el puente calce de orilla a orilla | sigue |
| cuevas: el techo de roca sigue el rectángulo girado por el yaw de la cueva | sigue |
| addOrientedBox: una cerca a 45° no deja un cuadrado invisible alrededor | sigue |
| props orientados: las cercas y muros del mapa no tienen cajas anchas e invisibles (solo alineadas o en tramos) | sigue |
| terreno: el suelo de cada finca queda a la cota de su plataforma (ninguna nivelación posterior lo pisa) | sigue |
| botín: un regalo en un punto con tipo preferido trae ese tipo (y los regalos traen de 2 a 4 objetos) | partidas |
| botín: no se recoge a mano a través de paredes y LOOT_PICKED no filtra el inventario a los demás | partidas |
| tormenta: cada fase mueve el centro (determinista con la semilla) y el nuevo círculo cabe en el anterior | partidas |

### mapasPequenos

| Prueba | Dónde queda |
| --- | --- |
| Resurgimiento con otro escenario no cambia el mapa elegido en la sala | partidas |
| pueblo_atomico: se elige en la sala como los demás mapas | partidas |
| pueblo_atomico: Battle Royale empieza en tierra | partidas |
| pueblo_atomico: Práctica empieza en tierra | partidas |
| pueblo_atomico: Equipos empieza en las bases del mapa aunque se pida avión | partidas |
| pueblo_atomico: la zona se cierra dentro del mapa | sigue |
| carguero: se elige en la sala como los demás mapas | partidas |
| carguero: Battle Royale empieza en tierra | partidas |
| carguero: Práctica empieza en tierra | partidas |
| carguero: Equipos empieza en las bases del mapa aunque se pida avión | partidas |
| carguero: la zona se cierra dentro del mapa | sigue |

### mapasSeparados

| Prueba | Dónde queda |
| --- | --- |
| Malecón: el botín del campo se coloca en tierra, dentro del mapa, y el catálogo completo aparece | partidas |
| Cocora: el botín del campo sigue igual (en tierra, fuera del río) | partidas |
| zona: el Malecón usa sus fases (el borde nunca va más rápido que ~5,5 m/s); el Cocora, las de siempre | partidas |
| Equipos en el Malecón: «Mapa completo» cubre el corredor y ninguna base cae al agua | partidas |
| nueva partida: nadie sigue montado en una atracción y se olvidan los árboles con fruta del mapa anterior | partidas |

### mapIdFlow

| Prueba | Dónde queda |
| --- | --- |
| mapIdFlow: la sala anuncia el próximo mapa y la partida lo usa | partidas |
| mapIdFlow: quien entra a mitad recibe el mapa | partidas |
| mapIdFlow: volver a Battle Royale vuelve al valle | partidas |
| mapIdFlow: un escenario no cambia el mapa elegido en la sala | partidas |
| mapIdFlow: la navegación se pide por mapa | partidas |

### matchRecorder

| Prueba | Dónde queda |
| --- | --- |
| stateDigest: cambia con la vida de un jugador y no con el orden de la lista | rustCanal y rustServidorPartidas graban y repiten |
| grabador: cabecera con las semillas, entradas y ticks en orden | rustCanal y rustServidorPartidas graban y repiten |
| grabador: sin activarlo no hay grabador ni archivos | rustCanal y rustServidorPartidas graban y repiten |
| grabador: una carpeta donde no se puede escribir no detiene la partida | rustCanal y rustServidorPartidas graban y repiten |
| reloj fijo mientras dura una entrada: todas las lecturas de la hora dan lo mismo | partidas (la hora de cada entrada va en la grabación) |

### mirasBotin

| Prueba | Dónde queda |
| --- | --- |
| botín: muchas más miras por partida (sueltas y montadas en armas) y todas las del catálogo | partidas |
| botín: la mira montada sale al azar entre las compatibles del arma | partidas |
| recoger un arma con mira y silenciador los pasa a los accesorios y al evento del dueño | partidas |
| los accesorios que da el servidor viajan con el jugador al empezar (el cliente los sincroniza) | partidas |

### navAvisosWatch

| Prueba | Dónde queda |
| --- | --- |
| navService ignora los avisos de node --watch y atiende los errores de verdad | Era del hilo aparte de Node, que `node --watch` interrumpía. En Rust no existe |

### parachuteToggle

| Prueba | Dónde queda |
| --- | --- |
| paracaídas: abrir, cerrar y volver a abrir con la misma tecla | sigue |
| paracaídas: mantener la tecla no lo abre y cierra en bucle | sigue |
| paracaídas: entre un cambio y otro hay una pausa | sigue |
| paracaídas: cerca del suelo no se puede cerrar | sigue |
| paracaídas (servidor): el paso con la misma pulsación que lo abrió no lo cierra | partidas |
| paracaídas: al caer de un sitio alto se abre solo | sigue |
| paracaídas: en una caída media se abre a mano (y no solo) | sigue |
| paracaídas: un salto normal en el suelo nunca lo abre | sigue |

### perfReport

| Prueba | Dónde queda |
| --- | --- |
| frecuencia de la pantalla: la de los fotogramas cortos, aunque muchos se pierdan | sigue |
| el resumen cabe en líneas cortas y dice lo que hace falta | sigue |
| informe: solo la red local, campos conocidos y texto limpio para la terminal | `solo_la_red_local` y `el_renglon_es_el_de_node` (informe.rs) |
| el servidor escribe una línea por informe, con límite de ritmo y sin mirar a los de fuera de la red | `el_renglon_es_el_de_node` y `uno_cada_segundo_y_medio` (informe.rs), y rustServidorRegistro |

### pingsYBotTactics

| Prueba | Dónde queda |
| --- | --- |
| marcas: el sanitizador acepta los tipos conocidos y limpia el nombre | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| marcas: solo, nadie más la ve; en equipos, la ven los compañeros y no los rivales | partidas |
| marcas: la roja de enemigo es un punto fijo (sin seguir a nadie) y «clear» quita la propia | partidas |
| marcas: azul con una pulsación, roja con dos seguidas, la mira sobre la propia la quita; una por jugador, 5 s | sigue |
| marcas: el cliente las manda con la T (la rueda cambia el apuntado en 3.ª persona) y las dibuja en el minimapa | sigue |
| bots: se apartan corriendo de una granada que cae cerca (no los fáciles) | partidas |
| bots: herido con un enemigo cerca, no se cura a la vista: busca un sitio que el enemigo no ve | partidas |
| bots: soltar la cobertura a medias (deja de querer curarse) no rompe la siguiente búsqueda ni el tick | partidas |
| tick: un fallo en la IA de un bot no deja congelados a los demás | `un_panico_queda_en_el_registro` (registro.rs): en Rust, un pánico no se queda en ese bot |
| bots: la búsqueda de cobertura de verdad devuelve un punto sin línea de vista o null | partidas |
| bots: se suben a un vehículo libre, lo conducen hacia la meta y se bajan al llegar | partidas |
| bots: no van a por un vehículo ocupado, volcado o de vuelo | partidas |
| marca: el nombre pierde los caracteres invisibles (de control, de ancho cero y bidireccionales) igual que antes | sigue |

### placedExplosives

| Prueba | Dónde queda |
| --- | --- |
| colocados: plantSpot pone la Claymore ~1 m delante en suelo firme | sigue |
| colocados: plantSpot rechaza agua, barranco y pared y acaba a los pies | sigue |
| colocados: el sensor se cruza con el cuerpo barrido, no al lado ni por encima | sigue |
| colocados: en cuesta el sensor sigue la pendiente (inclinado), no se corta contra el suelo | sigue |
| colocados: el daño de la Claymore va al cono de delante y poco detrás | sigue |
| colocados: límites por jugador y práctica | sigue |
| colocados: packPlaced / unpackPlaced ida y vuelta | sigue |
| Claymore: se planta delante mirando a donde se mira (no vuela) y gasta una | partidas |
| Claymore: explota cuando un enemigo cruza la línea; no al lado, ni antes de armarse, ni con el dueño | partidas |
| Claymore: un compañero de equipo la cruza sin que explote | partidas |
| Claymore: daño dirigido en la sala (delante sí, detrás no) | partidas |
| Claymore: máximo plantadas por jugador (la más vieja se retira) y la práctica no gasta | partidas |
| Claymore: otra explosión cerca la hace estallar (cadena) | partidas |
| C4: cerca del suelo se pega donde se pone, plano contra la superficie, y no explota solo | partidas |
| C4: lanzado vuela y se queda pegado donde cae | partidas |
| C4: pegado a un vehículo se mueve con él | partidas |
| C4: el detonador del dueño hace estallar todas sus cargas (y solo las suyas) | `pruebas::explosivos::el_detonador_estalla_solo_lo_suyo_y_pide_tenerlo_en_la_mano` |
| C4: máximo 3 pegados; con el último gastado la ranura sigue (detonador) | partidas |
| C4: muerto el dueño sigue puesto un rato (nadie lo detona) y se va si sale de la partida | `pruebas::explosivos::el_c4_de_un_muerto_dura_un_rato_y_el_de_quien_se_fue_se_quita` |
| bots: no lanzan la Claymore y su C4 estalla solo al rato | partidas |
| red: el detonador se valida (sin datos) y tiene límite de mensajes | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| C4: el último, lanzado al aire, se pega y se puede detonar (la ranura no se cierra mientras vuela) | partidas |
| C4: detonar las pegadas mientras otra vuela no cierra la ranura; la que vuela se detona después | partidas |
| C4: el detonador exige el C4 en mano (con un fusil, otro lanzable o recién sacado, no) | `pruebas::explosivos::el_detonador_estalla_solo_lo_suyo_y_pide_tenerlo_en_la_mano` |
| bots: su C4 lo detona el bot con el mismo camino (evento del detonador); muerto antes, queda huérfano | partidas |
| Claymore: un vehículo con un enemigo dentro que cruza el sensor la hace estallar (con solo el dueño, no) | `pruebas::explosivos::a_la_claymore_la_activa_un_vehiculo_con_un_enemigo_y_no_el_del_dueno` |
| red: player_threw dice si se colocó o se lanzó (gesto de los demás) | partidas |
| sala: resetExplosives olvida las posiciones del sensor; práctica con tope 20 por tipo | partidas |
| red: quien entra a mitad de partida recibe un C4 pegado a un vehículo | partidas |
| códec: los colocados viajan solo al cambiar y en el fotograma clave; uno nuevo los recibe | sigue |

### playerController

| Prueba | Dónde queda |
| --- | --- |
| stepPlayer: aceleración progresiva en suelo alcanza velocidad exacta sin salto instantáneo | sigue |
| stepPlayer: fricción progresiva en suelo desacelera suavemente hasta detenerse | sigue |
| stepPlayer: conserva el impulso horizontal al saltar y limita la aceleración aérea | sigue |
| stepPlayer: cliente y servidor convergen con 0.000m de desincronización bajo secuencia idéntica | partidas |
| stepPlayer: caída libre planea hacia donde mira la cámara y alterna entre planeo horizontal y picada vertical según pitch | sigue |

### practiceDummies

| Prueba | Dónde queda |
| --- | --- |
| práctica: los muñecos aparecen delante del jugador al aterrizar | partidas |
| práctica: los muñecos tienen vida infinita y no cuentan como vivos | partidas |
| práctica: «traer los muñecos aquí» los mueve sin crear más; al volver a la sala desaparecen | partidas |
| práctica: la zona no se cierra | partidas |
| práctica: GAME_STARTED trae los cargadores llenos del humano | partidas |
| dummyLayout: filas cada vez más lejos | partidas |

### practiceMode

| Prueba | Dónde queda |
| --- | --- |
| sala: LOBBY_JOINED (id propio) llega antes que el estado de la sala | partidas |
| partida libre: un humano solo, sin bots, sin daño de tormenta ni fin de partida | partidas |
| sala: la partida usa el mapa anunciado (nextSeed) y al volver al lobby se anuncia otro | partidas |
| partida libre: se empieza con todas las armas, explosivos y munición que no se acaba | partidas |
| partida normal: no se regala el arsenal | partidas |
| sala: el anfitrión cede el liderazgo a otro humano (no a un bot ni si no es anfitrión) | partidas |
| sala: solo el anfitrión puede expulsar, y nunca a sí mismo ni a un bot | rustServidor, «expulsar y pasar el mando: solo el anfitrión» |
| partida libre: curarse no gasta botiquines ni vendas (campo de entrenamiento) | partidas |

### protocol

| Prueba | Dónde queda |
| --- | --- |
| protocolo: nombres de evento únicos, congelados y en snake_case | sigue |
| protocolo: quantize equivale exactamente a Number(x.toFixed(n)) | sigue |
| protocolo: los sanitizadores del servidor solo usan eventos cliente->servidor declarados | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| protocolo: servidor y cliente no usan strings sueltos de evento en emit/on | sigue |

### puebloAtomico

| Prueba | Dónde queda |
| --- | --- |
| puebloAtomico: misma forma que el valle | sigue |
| puebloAtomico: sin agua en el área jugable | sigue |
| puebloAtomico: reapariciones y bases dentro y libres | sigue |
| puebloAtomico: el borde no se cruza | sigue |
| puebloAtomico: fijo salvo el botín | sigue |
| puebloAtomico: el suelo se dibuja solo alrededor del escenario y lo rodean montañas de desierto | sigue |
| puebloAtomico: arena de desierto, calles de concreto y pasto solo en los jardines | sigue |
| puebloAtomico: los objetos nuevos no tapan salidas, filas de equipos ni botín, y van donde deben | partidas |
| puebloAtomico: casas, cercas, materas y árboles conservan sus choques | sigue |

### puentesDestructibles

| Prueba | Dónde queda |
| --- | --- |
| puentes: dos puentes, cada uno en tramos con colisión y malla de balas propias | partidas |
| puentes: una granada no lo tumba; tres cohetes sobre un tramo sí, y se avisa | partidas |
| puentes: un tramo caído no tiene piso, ni cajas, ni malla de balas; los demás siguen | partidas |
| puentes: al empezar otra partida vuelven enteros | partidas |

### ranurasArmas

| Prueba | Dónde queda |
| --- | --- |
| ranuras: grupos de cada arma (el subfusil va con las de dos manos) | sigue |
| ranuras: dos principales; una tercera a mano cambia la de la mano y entra en su misma tecla | partidas |
| ranuras: la principal soltada deja su hueco y la siguiente entra ahí; el estado privado las lleva | partidas |
| ranuras: en las cajas el arma se cambia solo si se elige en el panel (la suya queda en la caja) | partidas |
| ranuras: la práctica tiene todo el arsenal (sin la regla) | partidas |
| ranuras: el `slot` de cada arma es la tecla de su ranura (la barra del HUD y la ayuda de teclas) | sigue |

### rapierWorld

| Prueba | Dónde queda |
| --- | --- |
| rapierWorld: el terreno coincide con getTerrainHeightAt (misma triangulación) | sigue |
| rapierWorld: cajas y cilindros dan la misma distancia y el mismo colisionador que antes | sigue |
| rapierWorld: una puerta o ventana desactivada (abierta/rota) no bloquea el rayo | sigue |
| rapierWorld: las edificaciones GLB tienen la medida de su caja y dejan pasar por sus huecos | sigue |
| rapierWorld: línea de visión igual que antes en cielo abierto y a través del terreno | sigue |
| rapierWorld: el borde del mundo bloquea y es determinista entre dos mundos del mismo mapa | sigue |
| rapierWorld: al liberar el mundo se vuelve a los raycasts anteriores sin errores | sigue |
| un mapa a medio armar que se descarta suelta su mundo de Rapier, en la sala también | rustServidorPartidas, «el mapa que se armó de antes»; en Rust la memoria se suelta sola |

### regalos

| Prueba | Dónde queda |
| --- | --- |
| regalos: cuatro modelos, cada uno con su versión abierta (desarmada) más ancha que cerrada | sigue |
| regalos: se abre con E, sus objetos caen alrededor y no se abre dos veces | partidas |
| regalos: un bot que llega a un regalo lo abre solo | partidas |

### reloadPlan

| Prueba | Dónde queda |
| --- | --- |
| plan: táctica si queda bala en la recámara, en vacío más larga; la munición entra con el cargador | sigue |
| plan: escopeta cartucho a cartucho, más corta con pocos cartuchos y bombea solo si estaba vacía | sigue |
| coreografía: la táctica no toca la manija y la vacía sí (mano en el cerrojo tras el cargador) | sigue |
| servidor: la munición entra al meter el cargador y se conserva si la recarga se corta después | partidas |
| servidor: la escopeta mete cartuchos uno a uno y disparar la interrumpe si ya hay alguno dentro | partidas |

### rename

| Prueba | Dónde queda |
| --- | --- |
| apodo: cambiarlo en la sala llega a todos sin recargar (misma conexión) | partidas |

### replayMatch

| Prueba | Dónde queda |
| --- | --- |
| repetir una partida grabada da el mismo estado en cada tick | `npm run repetir` será el de Rust: `las_partidas_congeladas_salen_iguales` y rustServidorPartidas |
| ticks seguidos tras un atasco: la repetición manda las mismas instantáneas y lo mismo a cada quien | `npm run repetir` será el de Rust: `las_partidas_congeladas_salen_iguales` y rustServidorPartidas |
| una entrada cambiada en el archivo se detecta después de aplicarla | `npm run repetir` será el de Rust: `las_partidas_congeladas_salen_iguales` y rustServidorPartidas |
| una entrada que falla al repetirse no detiene la repetición (como en vivo: se registra y se sigue) | `npm run repetir` será el de Rust: `las_partidas_congeladas_salen_iguales` y rustServidorPartidas |
| una grabación cortada o con una línea ilegible se repite hasta ahí y se avisa | `npm run repetir` será el de Rust: `las_partidas_congeladas_salen_iguales` y rustServidorPartidas |
| una grabación de una versión anterior se rechaza: su resumen miraba otras cosas | `npm run repetir` será el de Rust: `las_partidas_congeladas_salen_iguales` y rustServidorPartidas |
| traceTick devuelve el estado completo de ese tick | `npm run repetir` será el de Rust: `las_partidas_congeladas_salen_iguales` y rustServidorPartidas |
| con bots: la malla llega en el tick pedido, la repetición da lo mismo y la traza trae la memoria de cada bot | `npm run repetir` será el de Rust: `las_partidas_congeladas_salen_iguales` y rustServidorPartidas |

### replayRust

| Prueba | Dónde queda |
| --- | --- |
| dos personas lejos en el carguero: la puerta que abre una está abierta para la otra | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| sin pasos no aprueba | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| un paso distinto, un paso que Rust no da y un fallo del WASM no aprueban, y se dice en qué tick | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| lo que Rust devuelve mal se ve en cualquier campo: ausente o con otro valor | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| un error del comparador cuenta como fallo y no llega a la sala | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| si la huella de Rust no se puede leer, el mapa cuenta como distinto | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| consola: una grabación dañada sale con 1 y un WASM que no carga con 2, sin traza | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| un tick que falla al repetir no aprueba: pudo dejar pasos sin dar | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| una grabación cortada no aprueba: INCOMPLETA, con los ticks que se repitieron | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| nativo: el Malecón entero da los mismos pasos en Rust nativo | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| nativo: una salida distinta de la grabada no aprueba, y se dice el paso y el campo | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| nativo: un paso que Rust rechaza va en la bitácora, y el nativo también lo rechaza | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| nativo: si el proceso no arranca, muere, cierra la tubería o responde mal, no aprueba ni se cuelga | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| nativo: si la repetición lanza a mitad, el proceso no queda vivo | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| la bitácora anota cada llamada con su formato, en copias propias | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| consola: --nativo se dice en el resumen, y un argumento de más no se ignora | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| diffStep señala el primer campo distinto | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| diffStep compara por dentro el paseo de la Luna del Río | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| mapHash cambia con la semilla y con el mapa, y no acepta un mapa que Rust no juega | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| repetir en Rust cocora: a pie, paracaídas, puerta, vehículo y corte de red | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| repetir en Rust malecon_rio: a pie, paracaídas, puente levadizo, Luna del Río, carro, helicóptero y corte de red | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| repetir en Rust pueblo_atomico: a pie, vehículo y corte de red | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |
| repetir en Rust carguero: a pie, puerta, vehículo y corte de red | Compara los pasos con los de Node. Sin Node, los comparan partidas y las pruebas de `cocora-sim` |

### resurgence

| Prueba | Dónde queda |
| --- | --- |
| resurgence: empieza en el pueblo, en bandos, con arma inicial y sin tormenta ni avión | partidas |
| resurgence: una baja suma a la escuadra del atacante y una muerte a la de la víctima | partidas |
| resurgence: muerte propia o por caída no suma baja | partidas |
| resurgence: se reaparece a los 5 s, con vida completa, arma inicial y en un punto del escenario | partidas |
| resurgence: el botín del muerto queda en el suelo | partidas |
| resurgence: un bot que reaparece olvida su objetivo y su ruta | partidas |
| resurgence: al acabar el tiempo termina con el ganador y nadie reaparece después | `pruebas::partidas::resurgimiento_acaba_con_el_tiempo_y_nadie_reaparece_despues` |
| resurgence: sin fuego amigo | partidas |
| resurgence: la configuración llega saneada desde el cliente | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| resurgence: las cajas de los caídos no se acumulan (se quitan las más viejas) | partidas |
| resurgence: las escuadras empiezan en los extremos opuestos del escenario | partidas |
| resurgence: nadie usa vehículos voladores (ni el dron de bono ni desplegar drones) | partidas |

### reviveDistance

| Prueba | Dónde queda |
| --- | --- |
| bots: van hasta BOT_REVIVE_START_M del cuerpo (frenando al llegar) y solo entonces empiezan a revivir | partidas |
| bots: si algo no les deja acercarse, empiezan igual tras un momento cerca (sin pasar de REVIVE_RANGE) | partidas |
| reviveShiftFor: nada cerca, lo que falte después y como mucho REVIVE_SHIFT_MAX | sigue |
| soldierAvatar: solo se acerca el cuerpo de rodillas (la raíz no se mueve), suave, y el giro sale desde ahí | sigue |
| bots: cuerpo en agua de nadar a ~1 m de la orilla, van al punto de la orilla más cercano y lo reviven desde ahí | `pruebas::bots::a_quien_cayo_cerca_de_la_orilla_lo_levantan_desde_tierra` |
| bots: quietos sin poder revivir (p. ej. nadando) dejan ese cuerpo tras ~1 s y no se quedan parados para siempre | `pruebas::bots::quien_no_puede_levantarlo_lo_deja_un_rato_y_despues_vuelve` |
| bots: la decisión de ir a por un cuerpo junto al agua no cambia mientras caminan por la orilla | `junto_al_agua_como_en_node` (bots_equipo.rs) |
| bots: un cuerpo en agua de nadar sin orilla al alcance no se busca (a nado no se revive) | `pruebas::bots::a_quien_cayo_lejos_de_la_orilla_no_lo_buscan` |
| bots.js: frena solo en el último tramo de la ruta; un enemigo o una ronda nueva reinician la espera junto al cuerpo | Leía el código de `server/room/bots.js`. Lo que hace, partidas |
| isFinalNavLeg: sin malla o con el objetivo, sí; con la malla, en el último punto de la ruta (antes nunca) | partidas |

### reviveHitbox

| Prueba | Dónde queda |
| --- | --- |
| shared/revive: la misma regla para el cliente y el servidor | sigue |
| servidor: la caja de quien reanima desde lejos se acerca como su cuerpo, con el mismo ritmo, y vuelve al acabar | `pruebas::partidas::quien_reanima_se_acerca_al_pecho_del_caido_y_al_acabar_vuelve` y partidas |
| servidor: un tiro al torso que se ve acierta y uno a la raíz vacía falla; al rebobinar, la caja de ese instante | `pruebas::partidas::quien_reanima_se_acerca_al_pecho_del_caido_y_al_acabar_vuelve` y partidas |
| acercamiento: muerto, ocultado o fuera del suelo vuelve a 0 de golpe (un cuerpo tendido no se desliza) | sigue |
| servidor: muerto o fuera del suelo, la caja vuelve a la raíz de golpe | `pruebas::partidas::quien_reanima_se_acerca_al_pecho_del_caido_y_al_acabar_vuelve` y partidas |
| cliente: si un remoto reanima se toma de lo que se dibuja (interpolado), no de lo último recibido | sigue |
| servidor: la onda de una explosión alcanza el cuerpo acercado (no la raíz vacía); fuego y dron usan el mismo cuerpo | `pruebas::partidas::quien_reanima_se_acerca_al_pecho_del_caido_y_al_acabar_vuelve` y partidas |

### roomClock

| Prueba | Dónde queda |
| --- | --- |
| room.now: el reloj fijado manda; sin reloj, Date.now (también si una prueba lo reemplaza) | partidas (la hora y el azar salen de la grabación) |
| la lógica de la sala no lee Date.now() (todo pasa por room.now), salvo el programador del tick | partidas (la hora y el azar salen de la grabación) |
| misma semilla y mismo reloj: dos salas terminan en el mismo estado | partidas (la hora y el azar salen de la grabación) |

### roomRandom

| Prueba | Dónde queda |
| --- | --- |
| room.random con semilla sigue la serie de createRNG | partidas (la hora y el azar salen de la grabación) |
| room.random sin semilla usa Math.random (las pruebas que lo reemplazan siguen valiendo) | partidas (la hora y el azar salen de la grabación) |
| la lógica de la sala no llama a Math.random (todo pasa por room.random) | partidas (la hora y el azar salen de la grabación) |

### rustSocket

| Prueba | Dónde queda |
| --- | --- |
| un cliente que deja de leer 10 s no llena la memoria ni retrasa a los otros, y vuelve con un fotograma clave | sigue |

### sendGate

| Prueba | Dónde queda |
| --- | --- |
| isCongested: paquetes en cola de engine.io o bytes en el WebSocket por encima del tope | `al_atascarse_salta_ticks_y_al_volver_recibe_uno_clave` (red.rs) y rustSocket |
| SendGate: se salta los ticks mientras dura la congestión y avisa una sola vez al recuperarse | `al_atascarse_salta_ticks_y_al_volver_recibe_uno_clave` (red.rs) y rustSocket |
| SendGate: quien se va congestionado se olvida (no recibe un fotograma clave al aire) | `al_atascarse_salta_ticks_y_al_volver_recibe_uno_clave` (red.rs) y rustSocket |
| GameRoom: el humano congestionado no recibe world_tick y al recuperarse recibe un fotograma clave | `al_atascarse_salta_ticks_y_al_volver_recibe_uno_clave` (red.rs) y rustSocket |

### serverBotsAndDoors

| Prueba | Dónde queda |
| --- | --- |
| BOT_AI_CONFIG mantiene frecuencia de visión de bots entre 5 y 10 Hz | sigue |
| openNearbyClosedDoorsForEntity abre puertas usando la grilla espacial sin escanear puertas lejanas | partidas |
| bots escalonan su evaluación de visión a 5–10 Hz y reutilizan el objetivo cacheado entre ticks | partidas |

### serverProcess

| Prueba | Dónde queda |
| --- | --- |
| una línea partida en dos trozos llega entera, y las vacías no llegan | sigue |
| si el ejecutable no arranca lo dice y avisa una sola vez | sigue |

### shield

| Prueba | Dónde queda |
| --- | --- |
| escudo: levantado con pistola, revólver o machete; a la espalda con lo demás | sigue |
| escudo: cubre lo de delante levantado y lo de atrás a la espalda | sigue |
| escudo: dónde va en cada estado (lo que se ve y lo que cubre) | sigue |
| escudo en la partida: cuerpo a tierra o curándose con la pistola cubre la espalda, no el frente | partidas |
| escudo: para balas y machetazos, no explosiones, fuego, atropellos ni animales | sigue |
| escudo en la partida: el tiro de frente lo para (también a la cabeza); por la espalda pasa | partidas |
| escudo: se recoge del suelo, viaja en el snapshot y va en la caja al morir | `pruebas::personas::el_silenciador_y_el_escudo_que_ya_tiene_se_quedan_en_el_suelo` y partidas |
| escudo: hay escudos en el botín del mapa | partidas |
| bots: con escudo y un enemigo cerca sacan la pistola; lejos vuelven a su arma | partidas |
| escudo en el cliente: cuerpo, primera persona, HUD y modelo del suelo | sigue |
| escudo: de pie deja las piernas al aire; a la espalda, también la cabeza; agachado tapa todo | partidas |
| escudo: el francotirador y la .50 lo gastan el doble, y una explosión de frente lo gasta sin que la pare | partidas |
| escudo levantado: se anda más despacio, igual en el cliente y en el servidor; a la espalda, no | partidas |

### silenciador

| Prueba | Dónde queda |
| --- | --- |
| silenciador: qué armas lo admiten | sigue |
| silenciador: es un tipo de botín y el mapa garantiza algunas copias | partidas |
| silenciador: recogerlo lo guarda en los accesorios, no se duplica y la práctica lo da | `pruebas::personas::el_silenciador_y_el_escudo_que_ya_tiene_se_quedan_en_el_suelo` |
| silenciador: el saneador del disparo conserva sup solo si es true | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| silenciador: el disparo sale marcado como silenciado solo con silenciador puesto y arma compatible | partidas |

### simTiempoReal

| Prueba | Dónde queda |
| --- | --- |
| frameDeltas: efectos con el tope de 0.05 s, simulación con el tiempo real hasta 0.25 s | sigue |
| a 60, 30, 20, 10, 5 y 4 FPS el jugador simula 60 pasos por segundo (antes, a 10 FPS solo 30) | sigue |
| el acumulador se acota: un fotograma enorme no encadena una avalancha de pasos | sigue |
| frameDeltas reutiliza su objeto (se llama en cada fotograma: sin basura) | sigue |
| LocalPlayerController: un fotograma lento simula su tiempo real (12 pasos en 0.2 s), el normal lo de siempre | partidas |
| LocalPlayerController: la corrección de la reconciliación se desvanece con el tiempo real | sigue |
| LocalPlayerController: puede echarse antes de la primera corrección del servidor | sigue |
| LocalPlayerController: la bajada por la rampa del avión cuenta tiempo real | sigue |
| main.js pasa el tiempo real del bucle al jugador local | sigue |
| un fotograma de 0.25 s (15 pasos) llega entero al servidor, en paquetes válidos de 12 como máximo | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| predicción y servidor coinciden tras un fotograma de 0.25 s: el servidor simula los 15 pasos (sin corrección) | partidas |

### snapshotCodec

| Prueba | Dónde queda |
| --- | --- |
| códec: ida y vuelta reconstruye exactamente el snapshot completo | sigue |
| códec: lo frío solo viaja al cambiar o en fotograma clave; el avión es un objeto nuevo por tick | sigue |
| códec: la fauna lejana de todos los humanos no se envía | sigue |
| códec: una partida real con 2 humanos + 2 bots cabe holgadamente en 30 KB/s | vectoresProto (cocora-proto) y partidas |
| códec binario: valores fuera de columna (null, decimales de más, enteros enormes, >255 cadenas) viajan exactos | sigue |
| códec binario: sin tabla de ids un cliente nuevo espera al fotograma clave | sigue |
| códec binario: en una partida real reconstruye lo mismo que JSON en cada tick y ocupa menos | vectoresProto (cocora-proto) y partidas |
| códec binario: solo viajan los campos que cambian y un tick perdido nunca produce valores viejos | sigue |
| vehículos: ida y vuelta exacta y fuera del fotograma clave solo viajan los que se mueven u ocupados | sigue |
| vehículos: 14 en marcha y 20 jugadores caben en menos de 1.5 KB por tick | sigue |
| códec: apuntar viaja en cada tick (un byte, solo al cambiar) y lo decide el servidor con el botón del paso | vectoresProto (cocora-proto) y partidas |
| códec: un cambio frío manda solo ese campo y conserva los objetos que no cambiaron | sigue |
| códec: el fotograma clave a pedido pone al día a un cliente sin tocar lo de los demás | sigue |
| códec: un vehículo parado se manda al acercarse alguien y al cambiar, no en cada fotograma clave | sigue |
| códec: los drones viajan en binario, lo fijo solo al cambiar, y al quedarse sin ninguno llega la lista vacía | sigue |
| sala: la munición de reserva, las curas y los explosivos solo llegan a su dueño | vectoresProto (cocora-proto) y partidas |

### socketTransport

| Prueba | Dónde queda |
| --- | --- |
| primer intento: solo WebSocket, sin sondeo previo ni subida | sigue |
| respaldo: sondeo solo tras varios fallos seguidos; vuelve a WebSocket directo al conseguirlo | sigue |
| intervalo entre instantáneas: p50/p95/máximo y llegadas a ráfaga | sigue |
| NetworkManager: entra solo por WebSocket con espera corta, pasa al sondeo tras dos fallos y vuelve al conectar | sigue |
| el servidor deja el sondeo de respaldo | sigue |
| Socket.IO real: un proxy que acepta y no contesta da error en ~5 s (no en 20) | sigue |
| Socket.IO real: conecta directo por WebSocket y, con WebSocket bloqueado, pasa al sondeo | sigue |

### stateDigest

| Prueba | Dónde queda |
| --- | --- |
| stateRows: los números van con sus bits, para que Rust no imite cómo los escribe JavaScript | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota la posición de un jugador, en un solo bit | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota la munición del cargador | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota la reserva de munición | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota las vendas | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota los explosivos que lleva | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota un botín nuevo | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota un regalo abierto | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota una puerta abierta | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota una puerta rota | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota una ventana rota | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota un contenedor movido | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota un contenedor destruido | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota una bala en vuelo | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota una granada | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota el humo de una granada | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota el marcador | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota la hora de reaparición | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota el nivel en Carrera de armas | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota una petición de azar de más | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota el radio de la zona | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota cuánto falta para que la zona se mueva | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota hacia dónde se cierra la zona | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota la fase de la zona | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota el avión | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota el puesto en que cayó | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota el vehículo en que va | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota el asiento | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota los drones que guarda | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota el dron que maneja | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota la vida de un vehículo | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota quién va en un vehículo | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota un vehículo destruido | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota la posición de un animal | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota a quién persigue un animal | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota la munición de un dron | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota la vida de un dron | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota un paquete que viene cayendo | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota una pared de casa que cayó | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota un tramo de puente caído | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota una estructura derribada | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota un racimo menos en un árbol | partidas: el resumen de Rust es el de cada tick que grabó Node |
| stateDigest: se nota el reloj de las atracciones | partidas: el resumen de Rust es el de cada tick que grabó Node |

### staticFiles

| Prueba | Dónde queda |
| --- | --- |
| la página lleva todo a direcciones con versión, precarga los módulos y nunca se guarda sin preguntar | rustServidorHttp |
| con la versión de ahora vale un año; con otra se sirve lo de ahora, pero sin guardarlo | rustServidorHttp |
| texto y GLB comprimidos para otras máquinas, sin comprimir en la propia, y el contenido es el mismo | rustServidorHttp |
| si algo borra los comprimidos del disco, se sirve el archivo y se vuelven a hacer | rustServidorHttp |
| una petición de un trozo (Range) recibe el archivo entero, no un 404 | rustServidorHttp |
| nada fuera de las carpetas servidas ni archivos ocultos | rustServidorHttp |
| la página de verdad: cada import del juego está en la precarga una sola vez y existe | rustServidorHttp |

### stormDrop

| Prueba | Dónde queda |
| --- | --- |
| la primera espera empieza cuando aterriza el último y ya no se frena | partidas |

### swimming

| Prueba | Dónde queda |
| --- | --- |
| el río tiene la superficie a WATER_LEVEL y la profundidad esperada | partidas |
| isSwimmingAt: agua profunda sí; orilla, puente o caída desde arriba no | partidas |
| isHeadUnderwater: flotando la cabeza queda fuera; agachado o hundido, dentro | partidas |
| nadando con la cabeza fuera no se gasta aliento; sumergido sí, a 0 se ahoga y al sacarla se recupera | partidas |
| ahogarse hasta el final elimina al jugador con motivo "drown" | `pruebas::personas::quien_se_ahoga_muere_por_el_rio` |
| bucear: manteniendo agacharse se hunde (cabeza bajo el agua, gasta aliento) y al soltar vuelve a flotar | partidas |
| nadando no se puede disparar ni curar | partidas |
| caer desde gran altura en agua profunda nadable (laguna o río) inflige 0 daño por caída | partidas |
| Gran Malecón: nadar en el río Magdalena con la cabeza fuera no hace daño ni gasta aliento | partidas |

### teamBotLanding

| Prueba | Dónde queda |
| --- | --- |
| los bots de un bando apuntan a su base, no a cualquier sitio del valle | partidas |

### teamMode

| Prueba | Dónde queda |
| --- | --- |
| teamMode: la configuración se valida y los tamaños fijos mandan | sigue |
| teamMode: aliados, reparto de bandos y ganador por tiempo | sigue |
| teamMode: los puestos de salida no se pisan y miran al otro bando | partidas |
| teamMode: la validación de mensajes descarta bandos y opciones inválidos | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| teamMode: sin avión la ronda empieza en tierra, en bandos y sin bots si no se piden | partidas |
| teamMode: por defecto la ronda empieza saltando del avión sobre la zona y todos llegan a tierra | partidas |
| teamMode: sin fuego aliado los compañeros no se hacen daño; con él, sí | partidas |
| teamMode: eliminar al otro bando gana la ronda y la partida al llegar a las rondas pedidas | partidas |
| teamMode: se revive a un aliado manteniendo junto a su cuerpo | `pruebas::partidas::quien_reanima_se_acerca_al_pecho_del_caido_y_al_acabar_vuelve` |
| teamMode: rellenar con bots completa los bandos y los bots no se atacan entre sí | partidas |
| teamMode: la zona se cierra por pasos hasta el radio final y 0 la deja fija | sigue |
| teamMode: soltar el arma la deja en el suelo con su munición y un aliado la recoge | partidas |
| teamMode: los vehículos se reponen en cada ronda (y nadie sigue sentado) | partidas |
| teamMode: «Mapa completo» usa todo el valle con las bases en lados opuestos | partidas |
| teamMode: el inicio de ronda manda el mismo estado del mundo que una partida normal (con el daño de casas y puentes) | partidas |
| teamMode: volver a la sala es abandonar (no se le revive ni vuelve en la ronda siguiente) | partidas |
| teamMode: si todos los humanos salen a la sala, la partida termina aunque queden bots | partidas |

### testField

| Prueba | Dónde queda |
| --- | --- |
| mapa plano: misma forma que el del Valle, suelo a 20 m, sin agua y con sus zonas | sigue |
| mapa plano: las cajas del circuito tienen colisión y su techo se pisa | sigue |
| torre: cada piso es una sala cerrada; se llega por el ascensor a un sitio libre y dentro de su piso | sigue |
| torre: las consolas y el ascensor de cada piso se alcanzan; lo de cada piso queda dentro de su sala | sigue |
| hangar: circuito dentro de la sala; plazas y slalom dentro del óvalo; zonas del garaje cerca del ascensor | sigue |
| torre: nombres de los pisos para tp | sigue |
| mapa plano: no cambia el mapa del Valle (misma semilla, mismo mapa) | sigue |
| campo: solo el anfitrión a solas; aparece en el suelo, fuera de la torre, sin avión y con el arsenal | partidas |
| campo: caer no termina la partida y se reaparece en el ascensor del piso (o en la plaza) con todo | partidas |
| campo: dios, vida, dar y tp | partidas |
| campo: aparecer vehículos, bots, animales, botín y explosiones; quitar los retira | partidas |
| campo: tormenta on/off y reiniciar | partidas |
| campo: fuera del campo o sin ser anfitrión no hace nada; salir vuelve a la sala del Valle | partidas |
| saneado: solo comandos conocidos, palabras cortas y puntos finitos | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |

### text

| Prueba | Dónde queda |
| --- | --- |
| text: stripInvisible quita control C0/C1, ancho cero y control bidireccional; deja tildes, ñ y emojis | sigue |
| text: nombre, chat y ping usan la misma regla (también el rango C1) | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| text: el nombre se recorta por caracteres, sin partir un emoji | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |

### tickScheduler

| Prueba | Dónde queda |
| --- | --- |
| dueTicks: a su hora un tick; un poco antes (tolerancia) también; antes de eso, ninguno | `cuantos_ticks_tocan` (ritmo.rs) |
| temporizador de Windows (~15.6 ms de grano): sin ticks dobles por deriva y 20 ticks por segundo de media | `cuantos_ticks_tocan` (ritmo.rs) |
| delayUntil nunca es negativo y pide 1 ms de menos | `cuantos_ticks_tocan` (ritmo.rs) |
| medidas del tick: p50/p95/máximo de duración y retraso, recuperaciones y pausas | `las_medidas_guardan_los_ultimos_60_segundos` (ritmo.rs) |
| GameRoom: tras un atasco se simulan los ticks debidos pero sale una sola instantánea | `cuantos_ticks_tocan` (ritmo.rs) |
| GameRoom: si la vuelta del temporizador falla, se registra, no sale del callback y el siguiente tick queda armado | `un_panico_queda_en_el_registro` (registro.rs) |

### validation

| Prueba | Dónde queda |
| --- | --- |
| player_input: descarta tipos inválidos y posiciones incompletas | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| player_shoot: exige vectores finitos y normaliza la dirección | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| armas, curación e ids | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| configuración de bots: dificultad conocida y cantidad acotada | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| sanitizeName quita caracteres de control y bidi | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| RateLimiter: permite la ráfaga y luego limita, y se recupera con el tiempo | `el_limite_deja_pasar_las_mismas_llamadas_que_en_node` (limpieza.rs) |
| consumeMoveBudget: velocidad normal pasa, teletransporte se recorta | Ya no lo usa nadie: la sala corre los pasos |
| crate_take: id de la caja y una entrada o todo; sin datos válidos se descarta | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| servidor: todo mensaje cuyo manejador lee datos tiene su sanitizador (si no, llegaría undefined) | `todo_mensaje_se_atiende_con_su_limite_su_destino_y_su_limpieza` (limpieza.rs) |
| todo mensaje de C2S llega a la sala, salvo los que atiende la conexión | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| un saneador o un manejador que lanza no sale del oyente (cerraría el servidor) y el límite va primero | rustServidor, «un mensaje mal formado o de más» |
| nombres enormes se recortan antes de partirlos y los mensajes del cliente tienen tope de tamaño | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |

### vaultObstacles

| Prueba | Dónde queda |
| --- | --- |
| salto: la baranda del malecón se salta apoyando una mano (modo vault) y se cae del otro lado | sigue |
| salto: hacia el río la baranda también se salta y se cae al agua a flote | sigue |
| salto: la reja o cerca alta se trepa (modo vault_climb, más lento) y se pasa por encima | sigue |
| salto: los carros se pasan por encima del capó (modo vault_hood); el techo y uno en marcha, no | sigue |
| salto: el servidor (cola de entradas, choques con vehículos) hace el mismo salto que la predicción | partidas |
| salto: los muros altos no se saltan ni se trepan | sigue |

### vehicleDamage

| Prueba | Dónde queda |
| --- | --- |
| balas al Hummer ×1, explosivo ×2.5 (y la moto ×1) | partidas |
| resistencia: tiros de rifle para hacer estallar cada vehículo | sigue |
| cabina blindada: la ventana protege al que no dispara; el que dispara queda expuesto | partidas |
| moto: el piloto recibe los tiros | partidas |
| bici: sin vida, el tiro va al ciclista | partidas |
| destrucción: explosión mata a los de dentro y la baja es del atacante | `pruebas::vehiculos::al_destruirlo_mueren_los_de_adentro_y_la_baja_es_de_quien_lo_dano` |
| pasajero fuera de su arco no dispara; conductor nunca | `pruebas::vehiculos::el_pasajero_dispara_por_su_ventana_y_el_conductor_nunca` |
| atropello a 15 m/s hace daño y empuja | partidas |
| correr contra un vehículo parado no duele (solo aparta) | partidas |
| aliado no recibe daño (modo Equipos) | `pruebas::vehiculos::a_un_companero_lo_aparta_pero_no_lo_atropella_ni_con_fuego_amigo` |
| dos vehículos no se atraviesan (y el choque daña a los dos) | partidas |
| choque fuerte contra una casa daña el vehículo | partidas |
| enderezar con 6 avisos; si se aleja, se reinicia | partidas |
| atropello lanza a un lado y no arrastra (víctima en la línea central) | partidas |
| atropello a un animal: daño, lanzado y fuera del cuerpo | partidas |
| cabina blindada: el conductor nunca queda expuesto y la ventana vacía daña el vehículo | partidas |

### vehicleServer

| Prueba | Dónde queda |
| --- | --- |
| al empezar hay todos los vehículos (4 más en práctica), parados sobre el suelo | partidas |
| subir: el conductor primero; lejos no se sube; ocupado pasa al siguiente libre | partidas |
| dos piden el mismo vehículo en el mismo tick: uno conduce y el otro va al siguiente o no entra | partidas |
| el conductor que muere o se desconecta deja el asiento libre y el vehículo frena solo | partidas |
| bajar: fuera del vehículo, de pie; a más de 8 m/s hace daño | partidas |
| B pasa al siguiente asiento libre | partidas |
| mensajes de vehículos: id válido o se descartan | `cada_mensaje_se_limpia_o_se_descarta_como_en_node` (limpieza.rs) |
| snapshot: los vehículos viajan en el world_tick y los ocupantes llevan su vehículo y asiento | partidas |
| parados no gastan red: sin velocidad residual (solo viajan en los fotogramas clave) | partidas |

### vigilarFuentes

| Prueba | Dónde queda |
| --- | --- |
| avisa una vez por tanda, y no por lo que deja la compilación ni por leer un archivo | sigue |
| un cambio mientras compila se compila después, nunca a la vez | sigue |
| npm start y npm run dev son el servidor de Rust, y Node queda a un comando | sigue |

### zoneGuide

| Prueba | Dónde queda |
| --- | --- |
| zona cerrándose: línea al borde de donde va a quedar, no de donde está ahora | sigue |
| zona en espera: solo si está fuera de ella; sin zona, nada | sigue |
| el servidor manda el centro final mientras se cierra, y la línea acaba justo en el borde definitivo | partidas |

## Unión con `main` del 26-12-2026

`main` trajo pruebas que corrían su servidor de Node. Quedaron así:

| Prueba de `main` | Hoy |
| --- | --- |
| `melee` (las de la sala) | `rust/cocora-sala/src/pruebas/melee.rs`; las de `shared/` siguen en `test/melee.test.js` |
| `vidaCercana` (las de la sala) | `pruebas/cerca.rs`; las del códec siguen en `test/vidaCercana.test.js` |
| `faunaReacciones` | `pruebas/fauna.rs` |
| `drones`, `resurgence` | `pruebas/drones.rs` y las partidas congeladas |
| `cuentas` | `rust/cocora-server/src/{cuentas,con_cuenta,limpieza}.rs`, y con conexiones de verdad en `test/cuentas.test.js` |
| `codigoViejo` | `rust/cocora-server/src/vigia.rs` |
