# Primera persona con packs animados · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Las 7 armas de fuego principales usan en primera persona un rig de brazos + arma animado por un animador
(packs CC-BY 4.0), con sacar, quieto, disparar y recargar fluidos, sin subir la carga inicial ni bajar los FPS.

**Architecture:** Una herramienta (`tools/import_fp_pack.mjs`) convierte cada pack en un GLB ligero por ranura
(`client/assets/models/fp/<ranura>.glb`) con clips cortados y nombrados, más un JSON de metadatos (cámara, boca, línea de
mira, riel). En el cliente, un módulo nuevo (`client/js/player/fpPackRig.js`) carga el rig de la ranura al equiparla por
primera vez y lo dibuja en la escena del viewmodel en lugar de los brazos + arma actuales; una máquina de estados pequeña
traduce los estados de juego a clips.

**Tech Stack:** three.js 0.187 (`AnimationMixer`, `GLTFLoader` + meshopt), glTF-Transform (dequantize/resize/meshopt),
`sharp` en proceso aparte, Node `--test`, arnés `tools/fp_shots.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-05-primera-persona-packs-design.md`

## Global Constraints

- Packs fuente (no se suben enteros al repo; solo el GLB optimizado): `C:/Users/P1000/Downloads/animacioens brazos armas/*.glb`
  y `C:/Users/P1000/Downloads/armas-cc0-analisis/m4_pack/m4_pack.glb` (+ FBX original en `m4_pack/fbx/`).
- Mapeo: `assault_rifle` ← M4 (BarcodeGames); `rifle` ← AKM (Vlasov Daniil); `pistol` ← animated_pistol; `revolver` ←
  revolver_animated; `shotgun` ← la mejor de shotgun_animated / shotgun_animated (1); `smg` ← fps_animated_smg; `sniper`
  ← sniper_animated (todos DJMaesen salvo los indicados). Todos CC-BY 4.0: crédito en `client/assets/models/CREDITOS.md`.
- Por pack: ≤ 3 MB, texturas color 1024 / normal y metal 512, meshopt; nombres de clip de juego: `draw`, `idle`, `fire`,
  `reload`, `reload_empty`, `holster`, `inspect` (los que existan).
- Carga diferida al equipar la ranura; sin asignaciones por fotograma; un solo `AnimationMixer` activo.
- La duración de recarga en pantalla se escala a `WEAPONS[id].reloadMs` (la del servidor manda).
- Tercera persona, jugadores remotos, botín y armería no cambian.
- Rama local `feat/armas-cc0`; no se sube nada.

## Review Focus

- Cambiar de arma a mitad de una recarga o disparo: el clip nuevo arranca limpio (sin manos congeladas a medias).
- Pack aún cargando cuando se equipa el arma: se ve el viewmodel actual y luego se cambia sin parpadeo raro.
- Apuntar con y sin óptica con el arma del pack: centrado.
- Disparo automático largo (M4, subfusil): el clip `fire` se reinicia por tiro sin tartamudear.
- Rendimiento en gráfica integrada: medir FPS con el arnés antes y después.

---

### Task 1: Herramienta de importación de packs + M4 y AKM

**Files:** Create `tools/import_fp_pack.mjs`, `tools/fp_packs.json` (config por pack: fuente, escala, recortes de clip,
nodos de piezas), `client/assets/models/fp/assault_rifle.glb`, `client/assets/models/fp/rifle.glb`,
`client/assets/models/fp/packs.json` (metadatos medidos); Test `test/fpPacks.test.js`.

- [ ] **Step 1: Test que falla** — `test/fpPacks.test.js`: para cada ranura en `client/assets/models/fp/packs.json`, el
  GLB existe, pesa ≤ 3 MB, trae los clips listados con duración > 0, un nodo de cámara o una pose de cámara en el JSON,
  la boca (`muzzle`) y la línea de mira (`sight: { rear, front }`) en coordenadas del rig.
- [ ] **Step 2:** ejecutarlo → FALLA.
- [ ] **Step 3:** herramienta: leer el pack (convertir spec/gloss a metal/rugosidad), escalar a metros, cortar y renombrar
  clips según `tools/fp_packs.json`, quitar lo que no se ve en primera persona, texturas y meshopt; medir boca y línea
  de mira del arma del pack y escribirlos en `packs.json`. Importar M4 y AKM.
- [ ] **Step 4:** test → PASA; capturas de cada clip en el visor del controlador o con un arnés propio.
- [ ] **Step 5: Commit** `feat(primera-persona): importador de packs animados, M4 y AKM`.

### Task 2: Rig del pack en el viewmodel (M4 y AK en partida)

**Files:** Create `client/js/player/fpPackRig.js` (+ lógica pura de estados en un módulo testeable), Modify
`client/js/player/viewmodel.js`, `client/js/player/weapons.js` (eventos de disparo/recarga/cambio de arma),
`tools/fp_harness.html` si hace falta; Test `test/fpPackState.test.js`.

- [ ] **Step 1: Test que falla** — máquina de estados pura: `draw` al equipar, luego `idle` en bucle; `fire` por tiro
  (reinicia); `reload` o `reload_empty` según el plan de recarga con su escala de tiempo = clip / `reloadMs`; cambiar de
  arma corta cualquier clip.
- [ ] **Step 2:** ejecutarlo → FALLA.
- [ ] **Step 3:** carga diferida del GLB de la ranura; mientras carga, viewmodel actual; al estar listo, el rig del pack
  reemplaza brazos + arma de esa ranura; balanceo al caminar y retroceso actuales aplicados al rig; ADS centrando la
  línea de mira del arma del pack (y riel para ópticas); fogonazo y trazadora desde su boca.
- [ ] **Step 4:** test → PASA; capturas en cadera, apuntando, disparando y recargando (M4 y AK); FPS antes/después.
- [ ] **Step 5: Commit** `feat(primera-persona): rig animado de pack para M4 y AK en partida`.

### Task 3: Pistola, revólver, escopeta, subfusil y francotirador

**Files:** `tools/fp_packs.json` (recortes medidos de cada línea de tiempo de DJMaesen), `client/assets/models/fp/*.glb`,
`client/assets/models/fp/packs.json`, `client/assets/models/CREDITOS.md`; Test `test/fpPacks.test.js` (ya cubre todo).

- [ ] **Step 1:** encontrar los tramos de cada línea de tiempo (movimiento de cargador/corredera/cerrojo/cámara) y
  documentarlos en `fp_packs.json`; elegir la mejor de las 2 escopetas con capturas.
- [ ] **Step 2:** importar las 5; el test de packs pasa.
- [ ] **Step 3:** capturas de cada arma en cadera, apuntando, disparando y recargando; la escopeta bombea y carga
  cartucho a cartucho si el pack lo trae.
- [ ] **Step 4: Commit** `feat(primera-persona): pistola, revólver, escopeta, subfusil y francotirador animados`.

### Task 4: Mismas manos para las armas sin pack

Pedido del usuario: todas las armas del juego con primera persona buena, usando las mismas manos de los packs.

**Files:** `client/js/player/fpPackRig.js` (modo "brazos del pack + arma nuestra"), `client/assets/models/fp/arms.glb`
(brazos y dedos extraídos del pack de referencia, sin arma), `client/js/player/fpGripPoses.js` (poses de dedos por tipo de
agarre copiadas de los packs), clips por código para lo que no tiene pack; Test `test/fpGripPoses.test.js`.

- [ ] Armas: M249 (agarre de fusil, recarga de caja), M2 .50, RPG-7 y Javelin (al hombro), mortero y tatuco (emplazados:
  revisar si siguen con su sistema), lanzables (granada, aturdidora, humo: quitar anilla y lanzar; molotov: encender y
  lanzar; C4 y Claymore: colocar), curarse (vendas y botiquín).
- [ ] Manos ancladas por IK a puntos medidos de cada arma nuestra (empuñadura, guardamanos, cargador), dedos con la pose
  del pack más parecido; capturas por arma.
- [ ] Commit `feat(primera-persona): brazos del pack para armas sin animación propia`.

### Task 5: Machete y cuchillos

- [ ] Pack de cuchillo de DJMaesen (elegir el mejor de los 2) con sus ataques; el arma del pack se cambia por nuestro machete
  cafetero (y los cuchillos nuevos cuando entren), agarre medido; capturas.
- [ ] Commit `feat(primera-persona): machete con brazos y golpes animados`.

## Pedidos añadidos por el usuario (2026-12-05), después de las tareas 1-5

### Task 6: Disparo exacto en todas las armas
- Fogonazo y trazadora desde la boca real de cada arma (packs y no packs, con y sin silenciador); al apuntar con mira
  la trazadora debe verse recta hacia la cruz (convergencia desde la boca al punto de impacto, sin desvío lateral
  visible); el rayo de impacto sigue saliendo del ojo.

### Task 7: Armas completas
- Revisar pieza por pieza que cada arma se dibuje completa en primera y tercera persona y en el suelo; caso reportado:
  ametralladora de 100 balas (M249) a la que le falta una parte de arriba (cajón / tapa del cargador). Revisar
  `hideWithOptic`, `--drop`, `--split` y recortes.

### Task 8: Lanzacohetes RPG-7 con cohete visible
- El cohete se ve en la boca; al disparar sale (el proyectil del mundo parte de ahí) y el tubo queda vacío; la recarga
  mete un cohete nuevo por delante (animación de manos + pieza del cohete).

### Task 9: Nitidez en todas las calidades gráficas
- Texturas de armas, miras y brazos nítidas en los presets de calidad (mínima, baja, media, alta): mipmaps, anisotropía,
  resolución interna y escalado no deben emborronar el arma en primera persona.

### Task 10 (al final): Tercera persona
- Cada personaje sostiene bien cada arma visto desde la cámara libre (agarre, mano de apoyo, pose).

## Pedidos tras la primera prueba del usuario (2026-12-06)

El usuario probó tareas 1-5: "lo probado se ve muy muy bien". Encontró:

### Task 11: Nada de animaciones viejas
- A veces se ve primero el viewmodel viejo (brazos del cuerpo) antes que el pack: precargar en segundo plano los packs
  y `arms.glb` al empezar la partida (o antes) y no mostrar el viewmodel viejo de una ranura con pack; quitar código y
  assets viejos que ya no se usan (sin romper el respaldo si un pack falla).

### Task 12: Miras en todas las armas
- Mira nocturna/térmica (`night`) cortada o enorme en M4, AK y otras: revisar cada mira compatible en cada arma
  (cadera, de lado, apuntando).
- Miras flotando en armas sin riel (AK de pack, otras): añadir un riel/montura real (riel lateral o tapa con riel) para
  que la óptica quede acoplada.
- Al apuntar con mira de hierro y disparar (fusiles, pesadas, subfusiles) desaparecen texturas o se ve el interior del
  arma: plano cercano / retroceso en ADS.

### Task 13: Lanzamiento de granada moderno
- Lanzar con un movimiento de mano y brazo realista (preparar, impulso, soltar y seguir), como en los shooters modernos.

(Task 7 ya incluye: la M249 de 100 balas con caja que se quita y se vuelve a poner en la recarga.)
Orden acordado: 6 → 11 → 12 → 7 → 13 → 8 → 9 → 10.

### Task 14: Pulido, limpieza y optimización (al final)
- Velocidad de cada animación por arma (ni lenta ni acelerada; recargas escaladas al servidor, recarga táctica del
  francotirador lenta, golpes recortados del cuchillo) — ajustar tiempos o elegir tramos.
- Texturas y render nítidos y coherentes en todas las armas y brazos.
- Limpieza: retirar código y assets viejos sin uso (generadores v1/v2 y armasMelee si nada los usa, animaciones
  procedurales sustituidas por packs, tests de ids muertos), sin romper respaldos.
- Optimización: medir carga inicial y FPS; recortar lo que sobre.
- Resumen final para el usuario.
Orden: 6 → 11 → 12 → 7 → 13 → 8 → 9 → 14 → 10.

## Pedido del usuario (2026-12-06, al retomar)

### Task 15: Brazos con la ropa de cada personaje
- Los brazos de primera persona (de los packs y `arms.glb`) se quedan iguales: misma malla, manos, dedos y animaciones.
  Solo cambia lo que se ve: manga, guante y color de piel según el personaje elegido (`shared/loadout.js`
  `CHARACTER_OPTIONS`: soldado regular, selva, oficial, alta montaña, campesino paisa, guerrillero, Abelardo, Petro,
  Uribe, La garra, Bollo de yuca; 'auto' según el color del jugador).
- Por cada personaje mirar su modelo (`client/assets/models/characters/*.glb`): tela y patrón de la manga (camuflaje
  militar, saco, camisa, camiseta, uniforme a cuadros), si lleva guantes o no, y tono de piel.
- Técnica: máscara por pack (manga / guante / piel) hecha una vez en la importación + recoloreado en el material de
  primera persona con el patrón y colores del personaje (sin texturas nuevas por pack y personaje, sin coste por
  fotograma). Meshy solo si un traje no se logra bien así.
- Solo primera persona del jugador local; tercera persona y los demás jugadores no cambian.
Orden: 12 → 7 → 13 → 8 → 9 → 15 → 14. La Task 10 (tercera persona) se guarda en el plan pero NO se hace ahora: el usuario avisa cuándo.

## Pedido del usuario (2026-12-07)

### Task 16: Manos y brazos en los vehículos
- Hoy las manos en los vehículos se ven mal y se bugean. Que agarren bien e interactúen con cada vehículo:
  Hummer (volante a las 9 y 3, gira con la dirección, sin atravesarlo), moto (manubrio, giro del acelerador con la
  derecha al acelerar, maneta de freno/embrague), bicicleta (manubrio y frenos), helicóptero (palanca cíclica con la
  derecha, colectivo con la izquierda, se mueven con los mandos) y pasajero de transporte (manos quietas y naturales).
- Puntos de agarre medidos en cada modelo (`client/js/world/vehicleModels.js`: grips, steeringWheel, handlebar; añadir
  los que falten, p. ej. cíclico y colectivo del helicóptero), con los brazos del pack (`arms.glb` y la ropa del
  personaje) en primera persona y poses de dedos de `fpGripPoses.js`; revisar también la tercera persona del conductor.
- Sin asignaciones por fotograma; capturas por vehículo (quieto, girando, acelerando).
Orden: tras 14b.

## Pedidos del usuario (2026-12-07, después de jugar)

### Task 17: Explosivos reales (agarre, Claymore y C4)
- Cada lanzable se sostiene según su forma, tamaño y peso (granada, aturdidora, humo, bomba de tubo, molotov, C4,
  Claymore): dedos y muñeca bien colocados, sin temblores ni saltos, en primera y tercera persona.
- Claymore como la real: se planta (no se lanza) en el suelo delante del jugador, sobre sus dos patas, mirando hacia
  donde mira el jugador; tras armarse muestra un sensor (línea de láser fina o cable trampa) hacia delante; explota
  cuando un enemigo cruza la línea (no el dueño ni su equipo) y el daño va sobre todo hacia delante (cono). Animación:
  agacharse, abrir las patas, clavarla, apuntarla y armarla. Cambia reglas del servidor (pedido explícito del usuario).
- C4 real: se pega a la superficie donde se pone o se lanza (suelo, pared, vehículo si es posible) y no explota sola:
  el jugador saca el detonador (interruptor en la mano), levanta el seguro y pulsa para explotar sus cargas. Animación de
  colocar, sacar el detonador y pulsar. Cambia reglas del servidor (pedido explícito del usuario).
- Los demás ven lo mismo (red), práctica ilimitada; pruebas del servidor.

### Task 18: Armas pesadas reales (mortero, tatuco, RPG-7, Javelin, M2)
- Revisar emplazar/desplegar, apuntar, cargar, disparar y recargar de cada una con manos y física creíbles (peso,
  retroceso, trayectoria, cohete/proyectil visible), en primera y tercera persona; arreglar lo que esté raro.
Orden: tras 14b y 16 → 17 → 18 → revisión final de la rama → resumen al usuario.

### Task 19: Sonido real de todo el juego (fase 2)
- Disparos de cada arma con las grabaciones reales de Sonniss GDC 2016 (cuando el usuario las descargue en
  `Downloads/sonidos-sonniss-gdc2016`; solo recortes procesados al repo).
- Revisar y mejorar con la misma cadena (canal único, remuestreo con filtro, niveles medidos, mezcla) todo lo demás:
  explosiones (granada, C4, Claymore, cohete, mortero), detonador y anilla, recargas y mecánica de cada arma, casquillos,
  impactos de bala por material, cuchillo y machete, vehículos (motor, frenos, derrape), helicóptero y avión, pasos,
  curarse, interfaz; lo más real y con fuerza posible sin tapar los sonidos que importan para jugar.
Orden: después de la 18 (o antes si llegan las descargas de Sonniss).

### Task 20: Curarse con animación real (vendas y botiquín)
- Primera y tercera persona: sacar el objeto (vendas o botiquín) con la mano, abrirlo, y curarse de verdad: la venda se
  enrolla alrededor del antebrazo (o del sitio herido) y queda puesta; el botiquín se abre, se saca lo de dentro
  (gasa/jeringa/compresa) y se aplica; al terminar se guarda y vuelve el arma. Dedos bien colocados sobre el objeto, sin
  atravesar, sin temblores ni saltos, con la ropa de cada personaje (tarea 15), a cualquier ángulo de cámara, agachado y
  tumbado. Se cancela limpio si se interrumpe. Sonidos sincronizados con la animación (tarea 19A). Los demás lo ven.

### Revisión final de agarres (pedido del usuario)
- Antes del resumen final: revisar con capturas cómo agarran las manos cada arma, explosivo, arma blanca, arma pesada
  (M2 montada en primera persona incluida), vehículo y objeto, en primera y tercera persona, a varios ángulos y en
  movimiento; corregir lo que se vea raro.
