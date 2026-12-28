# Animaciones de nado (contexto)

Animaciones de nado del soldado en **tercera persona** (TP) y **primera persona** (FP), y la de **salir del agua trepando**.
No toca la física del agua, la corriente ni el daño del río (`shared/physics/` sigue igual).

## Resumen rápido

| Situación | `moveMode` | Tercera persona | Primera persona |
|---|---|---|---|
| Flotar quieto | `SWIM_IDLE` | Cuerpo vertical, clip `Swim_Idle`, se mece arriba/abajo (±3,5 cm a 1,7 rad/s) | Manos al frente "remando" en círculos suaves (sculling, un ciclo cada 3 s, como el clip de tercera persona) |
| Nadar | `SWIM` | Crol con clip `ual_swim_fwd`, cuerpo hundido 17 cm e inclinado (horizontal), cabeza fuera | Brazada alternada de crol, ciclo de 2,25 s (el del clip de tercera persona) |
| Nadar rápido | `SWIM_FAST` | Crol más rápido | Brazada ×1,41 más rápida (velocidad de nado rápido entre la normal) |
| Salir del agua | `VAULT` justo después de nadar | Manos fijas en el borde de la orilla/baranda, el torso se inclina y sube (0,8 s) | Las dos manos suben al borde, empujan y salen de la vista (0,85 s) |

- El **arma va guardada** mientras se nada y mientras se trepa, en ambas vistas.
- Los **demás jugadores lo ven igual**: el `moveMode` de nado ya viaja en las instantáneas y el avatar remoto usa el mismo `soldierAvatar.js`.
- La **cámara en FP** se mece suave con el agua.

## Archivos

### Nuevos
- **`client/js/player/tpSwim.js`**: capa procedimental de nado en tercera persona. `createTpSwim({ root, bones })` devuelve:
  - `step(dt, node, moveMode)` → desplazamiento vertical del cuerpo (hundirse al crol, mecerse al flotar) y detecta el inicio de la trepada.
  - `applyBody(lateral)` → inclina las caderas hacia delante al nadar (cuerpo horizontal).
  - `applyClimb(lateral, forward, up, sampler)` → IK de los dos brazos con las manos ancladas en el mundo al borde; inclina la espalda.
  - `climbing()` → si está trepando (sirve para guardar el arma).
- **`client/js/player/fpSwim.js`**: métodos mezclados en `FirstPersonWeaponRig` (`fpSwimMethods`):
  - `stepSwim(dt, info)` → dibuja los brazos del pack (los mismos que al conducir, vía `seatPackArms`) con brazada, flotar o trepar. Devuelve `true` si se encarga del fotograma.
  - `swimArmsShown()` / `endSwim()` → al salir esconde los brazos y vuelve a sacar el arma.
  - Exporta también `strokePoint()` y `climbPoint()` (trayectorias de las manos) para las pruebas.
- **`test/swimAnim.test.js`**: 3 pruebas (bucle de brazada cerrado y espejado, trepada sube y luego sale, hundimiento/inclinación TP, trepada solo tras nadar, rango del mecido).

### Modificados (enganches pequeños)
- **`client/js/player/soldierAvatar.js`**: importa y crea `tpSwim`; suma `swim.step()` a `body.position.y`; llama `swim.applyBody()` tras el IK de pies (1e) y `swim.applyClimb()` en la capa 7a; `ci.swimming` incluye `swim.climbing()`; el arma no se muestra mientras `swim.climbing()`.
- **`client/js/player/viewmodel.js`**: mezcla `fpSwimMethods`; en `stepView` llama `this.stepSwim(dt, info)` antes de conducir; `render()` y el vigilante cuentan `_swimShown`; `renderViewmodel` ya **no oculta** el viewmodel al nadar si hay brazos de nado (era la causa de que no se vieran los brazos en FP).
- **`client/js/player/controller.js`**: `fpRig.update` recibe `moveMode` y `vaulting`.
- **`client/js/player/camera.js`**:
  - Mecido FP en el agua: `bobY += sin(t·1,7)·0,035 + sin(t·0,83+1,3)·0,02`, `bobX += sin(t·0,9)·0,025`.
  - Arreglo: el límite de la cámara TP sobre el agua usaba la constante `WATER_LEVEL` (12,4, la del Cocora) y en el malecón (nivel −1,38) subía la cámara ~14 m y el avatar no se veía. Ahora usa `mapData.waterLevel`.

## Detalle de cada animación

### Tercera persona (`tpSwim.js`)
- **Crol**: el grafo de clips ya elegía `swimFwd` (`ual_swim_fwd`); encima se hunde el cuerpo `SWIM_CRAWL_SINK = 0,17` m y se rotan las caderas `SWIM_CRAWL_PITCH = 0,12` rad para que quede horizontal con la cabeza fuera.
- **Flotar**: nodo `swim` (`Swim_Idle`), cuerpo vertical con mecido `SWIM_FLOAT_BOB = 0,035` m.
- **Trepar**: empieza cuando el nodo anterior era `swim`/`swimFwd` y llega `MOVE_MODE.VAULT`. Busca la altura del borde con el muestreador del suelo delante (válida entre +1,1 y +3 m; si no, 1,65 m). Las manos van a 0,42 m delante y ±0,22 m a los lados, quietas en el mundo mientras el cuerpo sube. Peso: entra en 0,18 s, sale en el último 30 %. Dura `SWIM_CLIMB_TP_S = 0,8` s.

### Primera persona (`fpSwim.js`)
- **Brazada**: 7 puntos por mano (espacio de cámara) en una curva Catmull-Rom cerrada: entra delante arriba, tira por debajo, sale por el costado y vuelve. La mano izquierda es el espejo con medio ciclo de desfase. `SWIM_STROKE_S = 1,25` s, ×`SWIM_FAST_RATE = 1,45` en `SWIM_FAST`. Agarre `flat` (mano abierta).
- **Flotar**: manos bajas al frente haciendo círculos pequeños.
- **Trepar**: detectado con `nadaba && !swimming && vaulting`. Las manos suben al borde (22 %), empujan (63 %) y salen por abajo (15 %). `SWIM_CLIMB_S = 0,85` s.
- Transiciones de 0,3 s entre arma y brazos.

## Verificación
- Capturas en el juego (Gran Malecón, Práctica, tirándose al río desde el malecón): `docs/anim_nadar_tp_flotar.jpg`, `tp_crol.jpg`, `tp_crol_rapido.jpg`, `tp_fuera.jpg`, `fp_flotar.jpg`, `fp_crol_0.jpg`, `fp_crol_1.jpg`, `fp_trepar_0.jpg`.
- Rejillas del banco de pruebas: `docs/anim_nadar_arnes_tp_crol.png`, `arnes_tp_trepar.png`, `arnes_fp_crol.png`, `arnes_fp_trepar.png`.
- `node --test test/swimAnim.test.js`: 3/3. ESLint limpio en los archivos tocados.
- `npm run check` no pasa entero por cosas ajenas: `_r.mjs`/`_r2.mjs` sin seguimiento en la raíz (lint), `shared/map/maleconMap.js:955` (typecheck) y pruebas de `lights.js`.

## Pendientes / ojo
- **Choque con la sesión de saltos**: `tpVault.js` también anima el `VAULT`. Al salir del agua se apilan las dos capas (la suya en 6f, la mía en 7a después; la mía gana en los brazos). Conviene que `tpVault` no actúe si `swim.climbing()` es verdadero, o acordar quién la dibuja.
- En el juego la brazada FP quizá se vea un poco baja; se ajusta subiendo la Y de `STROKE_POINTS`.
- Fuera de alcance (física compartida): `isHeadUnderwater` en `shared/physics/collision.js` compara con `WATER_LEVEL` 12,4, así que en el malecón siempre cree que la cabeza está bajo el agua y el aliento baja aunque se flote.
- Nada de esto tiene commit.

---

# Cobertura táctica (contexto)

Esto lo hizo otra sesión y no tiene que ver con nadar; se apunta aquí para no perderlo. Nada tiene commit.

## Resumen rápido

- **Cubrirse:** junto a un obstáculo bajo (unos 0,72–1,48 m), **Alt izquierdo** agacha al jugador pegado a él. Con clic derecho (apuntar) se asoma por encima; si está en una esquina, se asoma por el lado. Al soltar el clic vuelve a cubrirse.
- **Recostarse en la pared:** contra un muro o columna alto (1,75 m o más), Alt apoya el hombro. En una esquina, al apuntar se inclina hacia fuera sin enseñar todo el cuerpo.
- Se sale con Alt, agachar, saltar, tumbarse, deslizar, esprintar en movimiento o alejándose del obstáculo. Mientras está cubierto la velocidad horizontal no pasa de 2,6 m/s.
- El HUD avisa cuando hay cobertura cerca (`[ALT] CUBRIRSE` / `[ALT] APOYARSE EN LA PARED`) y, ya cubierto, explica cómo asomarse y cómo salir. La tecla se puede cambiar en ajustes (id `cover`).
- Funciona en tercera persona (el avatar se agacha e inclina) y en primera (la cámara baja y se desplaza al asomarse).
- El servidor valida la postura en la simulación compartida. La caja de impacto cambia con ella: más baja cubierto y la cabeza expuesta al asomarse. Los demás la ven gracias al campo `cover` de la instantánea.

## Archivos

### Nuevos

- `shared/physics/cover.js`: la lógica.
  - `detectCover` usa `map.colliders.queryNear` y calcula la normal, la altura y la esquina; para las esquinas, `edgeOpen` mira a varias distancias y profundidades.
  - `readCoverInput` lee los botones y `stepCover` hace la máquina de estados (entrar, salir y asomarse).
  - `coverHitHeight`, `coverEyeHeight` y `coverPeekPart` dan la caja de impacto, la altura de los ojos y la parte del cuerpo asomada por el lado.
  - `packCover` / `unpackCover` meten la postura en 16 bits.
- `client/js/player/coverPose.js`: la pose procedimental del avatar (columna inclinada, cuerpo bajado y desplazado), el desplazamiento de la cámara en primera persona (`coverCameraOffset`), el ojo para el origen del disparo (`coverEyeFor`) y los textos del HUD.
- `test/cover.test.js`: 11 pruebas.
  - Detecta el muro bajo, y la caja de impacto es menor estando cubierto.
  - Asomarse por encima deja la cabeza expuesta y cuenta como tiro a la cabeza.
  - Esquina baja, asomando por el lado.
  - Muro curvo de bloques del Malecón: no da esquinas falsas.
  - Pared alta y columna.
  - Alt, saltar y no tener obstáculo; también que alejarse saca de la cobertura.
  - Empaquetado del estado, campos de la instantánea y de reconciliación.
  - Viaje completo por el códec binario desde `GameRoom`.

### Modificados (enganches pequeños)

- `shared/config.js`: nuevo botón `PLAYER_INPUT_BUTTONS.COVER = 1 << 7`.
- `shared/physics/playerController.js`: `stepPlayer` ahora es un envoltorio (`readCoverInput` → `stepPlayerCore`, que es el cuerpo de antes → `stepCover`). El estado tiene campos nuevos: `coverMode`, `coverNx`, `coverNz`, `coverTop`, `coverSide`, `coverPeek` y `prevCoverHeld`.
- `shared/physics/reconcile.js`: los campos de cobertura se añaden a `PREDICTION_CARRY_FIELDS`, y la cobertura se limpia si la instantánea trae `cover === 0`.
- `rust/cocora-sala/src/acciones.rs`: `getParticipantHeight` y `getParticipantEyeHeight` usan la altura de cobertura.
- `rust/cocora-sala/src/combate.rs`: el origen esperado del disparo se desplaza al asomarse por el lado. `intersectRayPlayer` comprueba además el cilindro de la parte asomada, y un impacto arriba cuenta como tiro a la cabeza.
- `rust/cocora-sala/src/sala.rs`: `cover: packCover(p)` en `serializePlayers`.
- `shared/snapshotCodec.js` / `shared/snapshotBinary.js`: el campo caliente `cover`, con 16 bits.
- `client/js/player/soldierAvatar.js`: `setCover()` y la llamada a `applyCoverPose` en `applyProceduralPose`.
- `client/js/player/camera.js`: unas 4 líneas con el desplazamiento de `coverCameraOffset` (los ojos, dx y dz). La sesión de vistas lo aplica además al pivote de tercera persona.
- `client/js/player/weapons.js`: el origen del disparo sale del ojo de cobertura.
- `client/js/player/controller.js` y `client/js/net/network.js`: pasan la cobertura al avatar propio y a los remotos.
- `client/js/core/settings.js` y `client/js/core/input.js`: la tecla `AltLeft`, con `preventDefault` para que el navegador no abra su menú.
- `client/index.html`, `client/style.css`, `client/js/ui/elements.js` y `client/js/ui/hud.js`: el aviso `#cover-prompt`.
- `test/snapshotCodec.test.js`: `cover: 0` en el jugador de prueba.

## Verificación

- `node --test test/cover.test.js`: 11/11. `test/snapshotCodec.test.js`: 16/16. ESLint está limpio en los archivos tocados.
- En el juego (Gran Malecón, Práctica, `devTeleport(372.91, 373.55)` mirando a π) se vieron:
  - el aviso del HUD;
  - la entrada en cobertura baja agachado;
  - el asomado lateral en primera persona, con el ojo desplazado unos 0,5 m;
  - el avatar agachado e inclinado en tercera persona.
- Capturas: `docs/anim_cobertura_1p_aviso.jpg`, `docs/anim_cobertura_1p_cubierto.jpg`, `docs/anim_cobertura_1p_asomado_esquina.jpg`, `docs/anim_cobertura_3p_cubierto.jpg` y `docs/anim_cobertura_3p_asomado_esquina.jpg`.

## Pendientes / ojo

- Falta comprobar con el navegador visible que el servidor acepta la tecla y que los demás jugadores ven la cobertura. Con el panel oculto, a 1–2 FPS, el reenvío o resincronización del servidor (`runSilentSteps`) perdía la pulsación. Eso ya pasaba antes, pero hay que revisarlo con FPS normales.
- No hay botón táctil para el móvil.
- La killcam y la repetición no graban la cobertura.
- El desplazamiento del pivote en tercera persona que añadió la sesión de vistas no se ha probado en el juego.
- `npm run check` falla en lint por archivos de otras sesiones. En las pruebas fallan `lightsPool`, `botsMalecon` y, a veces, un test de tiempos de `fpFetch`; ninguno tiene que ver con la cobertura.

---

# Saltos de obstáculos (contexto)

Esto lo hizo otra sesión y no tiene que ver con nadar; se apunta aquí para no perderlo. Nada tiene commit.

## Resumen rápido

- **Barandas** (malecón, ~1,1–1,38 m, etiqueta `railing`): salto con **una mano apoyada** y las piernas pasando de lado (`vault`, 0,5 s).
- **Rejas y vallas altas** (~1,8–2,25 m, etiqueta nueva `tall_fence`): se **trepan** por encima, más despacio (`vault_climb`, 1,15 s).
- **Carros quietos o lentos**: se pasa **por encima del capó** con las dos manos (`vault_hood`, 0,62 s). No vale si el techo del tramo pasa de 1,3 m, si el carro va a más de 1,5 m/s, si es un vehículo aéreo o si hay más de 2,9 m que cruzar.
- Se activa como el salto de siempre: saltar mirando al obstáculo. La trayectoria es un arco cinemático (suavizado en horizontal más un seno en vertical) y, si se cae al río, termina flotando.
- El servidor valida lo mismo con la simulación compartida, carros incluidos. Mientras alguien salta un carro lento, el carro no lo atropella.
- Los demás jugadores ven la animación por `moveMode` (`vault`, `vault_climb`, `vault_hood`). Va como texto en la instantánea, así que no hizo falta cambiar el protocolo.

## Archivos

### Nuevos

- `client/js/player/tpVault.js`: postura de tercera persona por fotogramas clave para cada modo (bajada del cuerpo, giro, inclinación, muslos, rodillas y objetivos de las manos con IK de dos huesos).
- `test/vaultObstacles.test.js` (6 pruebas): baranda, baranda hacia el río, reja alta (trepar, más lento), capó (rechaza el techo y el carro en marcha), el camino del servidor por `GameRoom` (cola de entradas y `vehicleCollisions`) y que los muros altos no se saltan.

### Modificados (enganches pequeños)

- `shared/physics/vault.js`: `railing` y `tall_fence` saltables y altura máxima por tipo (`VAULT_LOW_MAX = 1.38`, `VAULT_CLIMB_MAX = 2.25`). Exporta `VAULT_KIND` y `VAULT_DURATION`. `findVaultableObstacle(map, x, y, z, yaw, vehicles)` elige lo más cercano entre obstáculo fijo y carro; el resultado trae `kind`, `duration`, `dist`, `obstacleTopY` y `vehicleId`.
- `shared/config.js`: `MOVE_MODE.VAULT_CLIMB`, `MOVE_MODE.VAULT_HOOD` e `isVaultMoveMode()`.
- `shared/physics/playerController.js`: el salto toma la duración y el modo del obstáculo (campo nuevo `vaultMode`) y recibe los carros por `options.vaultVehicles`.
- `shared/physics/reconcile.js`: `vaultMode` en `PREDICTION_CARRY_FIELDS`.
- Mapas: las rejas altas pasan a `tall_fence` en `shared/map/maleconMap.js` (reja suroeste, reja de la Calle 72 y cajas de las vallas GLB), `shared/map/maleconUnified.js` (reja del borde) y `shared/map/maleconSouthLayout.js` (reja del parque).
- `rust/cocora-sala/src/acciones.rs`: pasa los vehículos a la simulación. `rust/cocora-sala/src/vehiculos.rs`: no atropella a quien salta si el carro va despacio.
- `client/js/world/vehicles.js`: `vaultBodies()` con el último estado de cada carro. `client/js/player/controller.js` y `client/js/net/prediction.js` lo pasan a la predicción.
- `client/js/player/controller.js`: en primera persona lanza el gesto de manos al empezar el salto.
- `client/js/net/network.js`, `client/js/player/tpCarry.js`, `client/js/player/soldierClips.js` y `client/js/player/animation.js`: reconocen los modos nuevos (clip de salto de base).
- `client/js/player/soldierAvatar.js`: unas 6 líneas para llamar a `tpVault.js` (bajada del cuerpo, postura y manos).
- `client/js/player/interactTimeline.js` y `client/js/player/fpInteract.js`: gestos de primera persona `vault` (mano izquierda al borde), `vault_climb` (las dos manos arriba, tirar y empujar) y `vault_hood` (las dos manos al capó). La cámara sigue el arco del salto.

## Verificación

- `npm run check` (lint + tipos + pruebas): salida 0, con 2 avisos de lint en archivos de otras sesiones.
- `test/vaultObstacles.test.js`: 6/6. `test/interactTimeline.test.js`: 13/13.
- En el juego (Gran Malecón, Práctica) el servidor confirmó el salto de reja trepando y el de capó.
- Capturas: `docs/anim_saltos_baranda_3p.jpg`, `docs/anim_saltos_reja_trepando_3p.jpg`, `docs/anim_saltos_reja_encima_3p.jpg`, `docs/anim_saltos_capo_3p.jpg`, `docs/anim_saltos_baranda_1p.jpg`, `docs/anim_saltos_reja_1p.jpg` y `docs/anim_saltos_capo_1p.jpg`.

## Pendientes / ojo

- Con el panel del navegador oculto (1–3 FPS) el servidor a veces devolvía al jugador: pierde pasos de entrada porque solo consume 3 por tick. A FPS normales debería ir bien, pero falta probarlo con el navegador visible y con otro jugador mirando.
- Tras los últimos retoques numéricos de `tpVault.js` y `fpInteract.js` no se volvió a pasar ESLint (se cortó por tiempo). Además, `fpInteract.js` lo cambió otra sesión después y no se revisó.
- Solo se probaron a mano las rejas y vallas etiquetadas como `tall_fence`. Puede haber otras rejas del mapa con otra etiqueta que no se puedan trepar.
- No hay animación propia de primera persona para el salto desde el agua (usa la de antes).

---

# Río del Malecón sin daño (contexto)

- `rust/cocora-sala/src/agua.rs`: nadar en el río Magdalena (Gran Malecón) **ya no quita vida** ni gasta aliento con la cabeza fuera.
  - Antes quitaba 14 de vida por segundo, 24 sin aliento, y gastaba el aliento 1,8 veces más rápido aunque se nadara con la cabeza fuera.
  - Ahora es como cualquier agua: la corriente solo empuja, y solo se ahoga quien sigue sumergido sin aliento.
  - Si se muere ahogado en el río, sigue reapareciendo en el paseo peatonal.
- Prueba nueva en `test/swimming.test.js`: 20 s nadando en el río del Malecón con la cabeza fuera, sin perder vida ni aliento; sumergido, sí se gasta aliento. Pasan 9/9. Comprobado también en el juego: 12 s nadando, vida 100.
- Crol en tercera persona: con el paquete de Meshy se usa su crol (`anim_nado_superficie_corriente`) y su forma de flotar. `tpSwim.js` sube el cuerpo a ras con `SWIM_CRAWL_SINK_MESHY`. Más detalle en `docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md`, sección 5.
