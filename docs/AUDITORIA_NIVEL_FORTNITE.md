# Auditoría: qué le falta al juego frente a Fortnite

Hecha el 25 de diciembre de 2026 leyendo el código de la rama `feat/texturas-casas-ventanas-puertas-paracaidas`. Cubre movimiento, animación y gráficos.

Cómo leerla:

- Lo que dice del juego sale del código, con el archivo al lado. No jugué una partida para escribirla, así que la sensación al mando queda por confirmar jugando.
- Lo que dice de Fortnite es de memoria, hasta mediados de 2026. No lo medí.
- No revisé sonido, HUD, armas en primera persona, vehículos ni animales.

## El límite de partida

Fortnite corre en Unreal Engine 5 con geometría y luz que un navegador no puede igualar, y lo mantiene un estudio de cientos de personas. Este juego corre en Three.js dentro del navegador y debe andar en gráficas integradas. Medido en esta sesión en una Intel UHD 620 a 1280 × 720, en el valle del Cocora: 44 ms de GPU por fotograma en calidad alta (unos 22 FPS), 20 ms en baja y 9 ms en el modo de teléfono simulado.

Por eso la meta útil no es la tecnología de Fortnite. Es lo que el jugador percibe primero: que el personaje responda bien, que se mueva sin patinar y que la imagen tenga un solo estilo. En ese orden hay más que ganar en animación que en gráficos, y el movimiento ya está cerca.

## 1. Movimiento

Es la parte más completa. La simulación va a 60 pasos por segundo y es la misma en servidor y cliente (`shared/physics/playerController.js`), con predicción y corrección.

| Fortnite | El juego hoy | Falta |
|---|---|---|
| Correr, agacharse, saltar | Caminar 5,5 m/s, correr 8,2, agachado 3,4, salto con margen de borde (0,10 s) y memoria de botón (0,12 s) | Nada |
| Deslizarse | Sí, con impulso, freno en subida y aceleración en bajada (`SLIDE_FEEL_CONFIG`) | Nada |
| Trepar cualquier borde hasta la altura de la cabeza | Solo lo etiquetado: cercas y muros bajos hasta 1,38 m, rejas hasta 2,25 m, contenedores, capó de carro y ventanas (`shared/physics/vault.js`) | Trepar un borde cualquiera: techo bajo, roca, balcón, muro sin etiqueta |
| Saltar obstáculos bajos sin soltar la carrera | Hay que pulsar W + Espacio | Salto automático al correr contra un obstáculo bajo |
| Carrera táctica con barra de energía | Correr sin límite | Es una decisión de diseño, no un defecto |
| Nadar y bucear | Sí, con aliento, buceo y salida trepando | Nada |
| Patada en la pared, rodar al caer, salto desde el borde (capítulo 6) | No hay | Opcional. Hay plancha desde la carrera, cuerpo a tierra y cobertura, que Fortnite no tiene |
| Mando con ayuda de puntería | No encontré lectura de mando en `client/js` | Mando y ayuda de puntería |
| Servidor a unos 30 pasos por segundo | 20 pasos por segundo (`server/room/constants.js`), los demás jugadores se ven con 100 ms de retraso | Subirlo cuesta CPU y red; no es lo primero |
| Construir | No hay | Fuera de esta auditoría |

El juego tiene además saltos encadenados y giro en el aire al estilo Quake (`bhopPerfectBoost`, `airAccel`). Fortnite no los tiene. Conviene decidir si se quedan, porque cambian cómo se ve y se juega un tiroteo.

## 2. Animación

Aquí está la mayor distancia. La base técnica es buena: grafo de estados con mezclas (`soldierAnimGraph.js`), pies que se apoyan en el terreno (`footIK.js`), manos sujetas al arma por IK, inclinación al girar y frenar, y menos actualizaciones para los personajes lejanos (`animLod.js`). Lo que falta es material y capas encima.

| Fortnite | El juego hoy | Falta |
|---|---|---|
| Caminar y correr en 8 direcciones, con la cadera girando hacia donde se va | Una sola dimensión: quieto, caminar, correr y esprintar hacia delante, y los mismos clips al revés para retroceder (`LOCO_ANCHORS`). No hay clips de paso lateral ni diagonal | Clips laterales y diagonales, retroceso propio y mezcla en dos dimensiones. Es lo que más se nota en tercera persona |
| Arranque, frenada y cambio brusco de dirección con animación propia | Fundido de 0,18 s entre poses y una inclinación del cuerpo calculada (`TP_LEAN`) | Clips de arrancar, frenar y pivotar |
| Girar en el sitio | Sí, un paso para realinear los pies al pasar de 0,96 rad (`TP_TURN`) | Poco |
| Salto con despegue, aire y caída | Sí, tres poses por velocidad vertical y amortiguación al caer (`jumpPhases.js`) | Poco |
| Cambios de postura animados | De pie, agachado y tendido se funden; cada uno tiene un clip de avance | Transiciones propias |
| Cuerpo que cae según el golpe | Siete caídas según de dónde viene el golpe y si es a la cabeza (25 de diciembre). No hay cuerpo con física | Cuerpo con física (Rapier ya está en el proyecto), y que el arma caiga al suelo |
| Reacción al recibir un tiro | Dos clips sumados en el torso: pecho y cabeza (`hitReaction.js`) | Más variedad por zona y dirección |
| Cara y dedos | El soldado base tiene 24 huesos, sin dedos ni cara. Algunos personajes sí traen dedos (`rigProfile.js`, `hasFingers`). No hay parpadeo ni gestos de cara | Parpadeo, mirada y dedos en todos. Exige rehacer el esqueleto de varios cuerpos |
| Cientos de bailes | 6 gestos (`shared/emotes.js`) | Cantidad, no técnica |
| Captura de movimiento de estudio | Unos 40 clips: generados con Meshy y la librería libre de Quaternius | Calidad del material de origen |

### Patinaje medido

Medido el 25 de diciembre con `node tools/medir_patinaje.mjs` (personaje selva, con fusil): velocidad de la punta del pie mientras está apoyada, como parte de la velocidad del cuerpo. Lo ideal es 0 %. «Antes» son los clips de Meshy; «ahora», la locomoción en 8 direcciones del paquete «Rifle 8-Way Locomotion Pack» de Mixamo (`soldier_loco8.anim.glb`), que entró ese mismo día.

| Velocidad | De frente | Hacia atrás | De lado | Diagonales |
|---|---|---|---|---|
| 2,5 m/s (curándose) | 52 → 6 % | 49 → 12 % | 79 → 8 a 10 % | 5 a 14 % |
| 5,5 m/s (caminar del juego) | 51 → 8 % | 51 → 10 % | 75 → 4 a 7 % | 5 a 19 % |
| 8,2 m/s (esprintar) | 31 → 5 % | no se esprinta | 73 → 4 a 6 % | 5 a 17 % |

Los clips de antes daban zancadas de trote y solo iban de frente: las piernas se giraban hasta 45° hacia el avance y de lado el pie se arrastraba. Ahora hay un clip por dirección y marcha (24 en total) y una mezcla por dirección y velocidad. El peor caso es retroceder en diagonal a la derecha (14 a 19 %): ese clip del paquete patina más que los demás.

Agachado, a 3,4 m/s: de lado 80 → 3 a 7 %, de frente 14 → 11 %, hacia atrás 12 → 17 %, y en diagonal entre 4 y 8 %, salvo hacia delante a la izquierda, que empeora (14 → 32 %) porque ese clip del paquete patina más.

Las zonas de impacto del servidor siguen ahora la dirección de avance (`shared/hitboxLoco8.data.js`): los clips nuevos inclinan el tronco distinto en cada una. Las muertes según el tiro entraron el mismo día. El paquete trae además giros de 90°, sin conectar todavía.

Además hay dos animaciones hechas y sin conectar, anotadas en `CAMBIOS.md`: la patada a la puerta y asomarse en pared alta.

## 3. Gráficos

El trabajo de rendimiento es fuerte: resolución interna con reescalado y nitidez, calidad que baja sola si el equipo no llega, vegetación por bloques con versiones lejanas, y tres niveles para teléfono (`client/js/core/quality.js`). Lo que falta está en la luz y en la unidad de estilo.

| Fortnite | El juego hoy | Falta |
|---|---|---|
| Un solo estilo en personajes, mapa y armas | Tres a la vez: dibujo animado con contorno (`materials.js`), materiales realistas en terreno y casas (`terrainPbr.js`) y personajes de Meshy con textura pintada | Decidir un estilo y llevar todo a él. No cuesta FPS; cuesta trabajo de arte |
| Sombras hasta el horizonte | Un mapa de 2048 px que cubre 56 m alrededor del jugador (`sky.js`, `SUN_SHADOW_HALF`). Más lejos nada proyecta sombra | Sombras por tramos de distancia, solo en calidad alta |
| Sombra suave en rincones y bajo los objetos | No encontré oclusión ambiental en el posproceso (`postFx.js`) | Oclusión ambiental, solo en alta |
| Luz que rebota e interiores iluminados | Sol, luz de cielo y hasta 6 luces puntuales | No es alcanzable en tiempo real aquí. Se puede aproximar con luz de cielo por zona |
| Mapeo de tonos de cine | La escena del juego no aplica mapeo de tonos; la vitrina de la sala sí (`lobbyShowcase.js`). Hay brillo, saturación, contraste y viñeta | Mapeo de tonos y exposición. Es el cambio más barato de la lista |
| Agua con reflejo | Textura de corriente, normales y espuma (`water.js`). No encontré reflejo del cielo ni del entorno | Reflejo del cielo como mínimo |
| Día, noche y clima | El sol no se mueve durante la partida | Opcional |
| Personajes de 30 a 60 mil triángulos con tela y pelo | De 11 a 25 mil triángulos, texturas de 512 a 1024 px | Depende del estilo que se elija |
| Efectos al pisar, deslizar y caer | No lo revisé | Revisarlo |

Con 22 FPS en calidad alta en una gráfica integrada, sombras lejanas y oclusión ambiental solo caben en equipos con gráfica dedicada. En los demás, el mapeo de tonos y la unidad de estilo son lo único de esta tabla que no cuesta fotogramas.

## Orden de trabajo

Cada etapa cabe en una o dos sesiones conmigo y termina con algo que se puede ver jugando. El orden va de lo que más se nota por menos trabajo a lo más caro.

1. Locomoción en 8 direcciones. Hecha de pie y agachado el 25 de diciembre (tabla de patinaje de arriba), con las zonas de impacto por dirección.
2. Arranque, frenada y pivote, y la cadera girando hacia la dirección de avance.
3. Trepar cualquier borde. Va en `shared/physics/vault.js`, así que toca predicción, bots y la prueba `vaultObstacles`, y hay que reiniciar el servidor.
4. Muerte según el golpe. Hecha con clips el 25 de diciembre; queda el cuerpo con física.
5. Luz barata: mapeo de tonos y exposición, y reflejo del cielo en el agua. Con fotos de antes y después y la medida de GPU.
6. Decidir el estilo único y aplicarlo por partes: primero personajes, luego casas y vegetación.
7. Sombras lejanas y oclusión ambiental, solo en calidad alta.
8. Mando y ayuda de puntería.
9. Cara y dedos en todos los personajes.

Qué hago yo: el código, las herramientas de importación, las pruebas, las capturas y las medidas de FPS.

Qué necesito de ti:

- Decisiones: qué estilo visual, si quieres barra de energía al correr, si se quedan los saltos encadenados y si mandan los teléfonos o el PC.
- Los clips que no se pueden generar aquí. Mixamo es gratis y permite usarlos en juegos, pero pide entrar con una cuenta de Adobe, así que la descarga es tuya. La librería de Quaternius es libre y ya se usa; Meshy también.
- Jugar cada etapa y decirme cómo se siente. Eso no lo puedo medir.
