# Atracciones del Gran Malecón: contexto

Este documento explica dos atracciones del Gran Malecón del Río en *Batalla en el Cocora*:

- el **puente levadizo**, que se sube y se baja desde la caseta de control;
- la rueda de la fortuna **Luna del Río**.

Cuenta cómo funcionan, qué archivos tocan, cómo se prueban y qué falta.

> El servidor manda. El cliente solo dibuja y sugiere. El estado del puente sale de una **función pura** de un objeto de control y del reloj de la atracción, así que cliente y servidor calculan siempre el mismo ángulo.

---

## 1. Puente levadizo (`bascule`)

### 1.1 Máquina de estados

Está en `shared/map/maleconSouthLayout.js`.

| Fase | Duración | Qué pasa |
|---|---|---|
| `closed` | — | El tablero está abajo y se puede cruzar. |
| `warning` | 6 s | Bajan las plumas de barrera. El tablero sigue abajo y todavía se puede cancelar. |
| `raising` | 8 s | El tablero sube hasta `maxAngle`. Las plumas siguen abajo. |
| `open` | 30 s (`autoLowerSec`) | El tablero está arriba. Si nadie lo opera, baja solo. |
| `lowering` | 6 s | El tablero baja. Cuando el ángulo es menor de 0.02 rad vuelve a `closed` y se puede cruzar. |

Piezas principales:

- `BASCULE_CONTROL`: guarda las duraciones de cada fase. `BASCULE_OPERATE_REACH = 2.6` m es el alcance desde la caseta.
- `createBasculeControl()` crea el objeto de control `{ phase: 'closed', since: 0, from: 0 }`.
- `basculeControlState(ctrl, clockSec)` es la función pura. Devuelve `{ phase, angle, since, endsAt, barriersDown, passable }`.
- `commandBascule(ctrl, clock, 'raise' | 'lower' | 'toggle')` aplica una orden:
  - `raise`: de `closed` pasa a `warning`. Si está en `lowering`, vuelve a `raising` desde el ángulo actual. Si está en `open`, reinicia la espera.
  - `lower`: de `warning` vuelve a `closed`, es decir, cancela. Desde `raising` u `open` pasa a `lowering` desde el ángulo actual.
- `nearBasculeCabin(cab, x, z, reach)` mide la distancia a la caja de la caseta en coordenadas del corredor.
- `createSouthContext()` expone `bascule`, `basculeState()` y `basculePassable()`.

### 1.2 Servidor

- `rust/cocora-server/src/limpieza.rs`: la atracción `'bascule'` acepta las acciones `raise`, `lower` y `toggle`.
- `rust/cocora-sala/src/atracciones.rs`, la parte del puente:
  - exige estar junto a la caseta (`nearBasculeCabin`), no ir montado en otra atracción y estar a 4.5 m o menos sobre el terreno;
  - ignora órdenes repetidas que llegan con menos de 0.5 s de diferencia (`south.basculeLastCmdAt`);
  - luego llama a `commandBascule`, a `map.updateSouthClock` (que activa o desactiva los colisionadores del tablero y del hueco) y emite `ATTRACTION_STATE`.
- `serializeAttractionState` incluye `bascule: { phase, since, from }`. El jugador que entra a mitad de partida recibe ese estado y queda sincronizado.
- `rust/cocora-sala/src/malecon.rs` reinicia `southContext.bascule` en cada mapa nuevo.
- Si alguien está sobre el tablero cuando sube, pierde el suelo y **cae al canal**. Lo hacen las colisiones reales: `basculeColliders` y `basculePassable`.

### 1.3 Cliente

- `client/js/world/maleconSouthFeatures.js`: `updateSouthBascule(bascule, clockSec, dt, state)` anima el tablero y las plumas con el estado que manda el servidor.
- `client/js/world/maleconLoader.js`:
  - `syncMaleconAttractionState` aplica `state.bascule` y llama a `updateSouthClock`.
  - `findNearbyMaleconAttraction` muestra uno de estos avisos:
    - `[E] SUBIR EL PUENTE LEVADIZO`
    - `[E] BAJAR EL PUENTE LEVADIZO`
    - `[E] CANCELAR: NO SUBIR EL PUENTE`
- `client/js/ui/hud.js`: si el jugador mira hacia la caseta, el aviso del puente gana al botín cercano. Antes, el botín se quedaba con la tecla E.

### 1.4 Datos del mapa

- `shared/map/maleconMap.js`: `basculeCabinWorld` es la caja de la caseta en coordenadas del mundo, solo en el segmento sur.
- `shared/map/maleconUnified.js`: `basculeCabinWorld` se transforma con `toWorld(south, x, z)` porque el segmento sur está espejado.
- La colisión del tablero levantado es trabajo de otra sesión (`colision-atracciones`, en `maleconMap.js` / `movers`). Esa parte no se tocó.

---

## 2. Luna del Río (rueda de la fortuna)

Las reglas y el recorrido están en `shared/map/ferrisRide.js`, el mismo cálculo en servidor y cliente.

### 2.1 Cómo se usa

| Momento | Tecla | Qué pasa |
|---|---|---|
| En la losa, frente a una cabina de abajo | `E` | Camina a la puerta, lleva la mano, las hojas se abren, entra y se cierran (2 a 3 s). |
| Dentro, de pie | `W A S D` | Camina dentro de la cabina, a 1.25 m/s como máximo. |
| Dentro | `ESPACIO` | Se sienta en la banca o se levanta. |
| Dentro, con la cabina abajo | `E` | Abre la puerta y sale caminando a la losa. |

- Caben 2 por cabina, cada uno con su lado de la banca. Si va llena, el aviso lo dice.
- Solo se sube por el lado de la puerta (el de la baranda de la fila). Por detrás, el aviso dice que la puerta está del otro lado.
- En lo alto no se puede bajar.

### 2.2 Medidas

| Parámetro | Valor |
|---|---|
| Radio / altura del eje | 12.8 m / 16.0 m (15.2 del GLB + `FERRIS_LIFT` 0.8) |
| Giro | 0.035 rad/s (una vuelta en unos 180 s) |
| Ventana para subir o bajar | piso a 0.3 m o menos del punto más bajo (unos 12 s por cabina) |
| Losa de embarque | 5.4 × 4.4 m, arriba a 0.62 m |
| Fondo de la cabina en lo más bajo | 0.69 m |

### 2.3 Cómo funciona

- **Viaje** (`ridingAttraction`): `phase` `enter`, `in` o `exit`; `since` (reloj en que empezó); y `lx`, `lz`, su lugar **dentro de la cabina**. `ferrisRiderWorld` lo pasa al mundo.
- **Sin temblor:** `stepPlayer` solo mueve `lx` y `lz`. Cliente y servidor suman ese lugar a la pose de la cabina. La reconciliación corrige `lx`/`lz` solo si difieren más de 15 cm, porque los relojes de ambos se llevan unos milisegundos.
- **El servidor manda:** revisa puerta, distancia, altura, puesto libre y cabina abajo (con 0.6 s de margen). Reenvía el reloj cada 5 s, o cada 2 s si alguien va en la rueda.
- **Puerta:** el cliente la abre y la cierra según el tramo de cada pasajero (`ferrisRideDoorOpen`). Las hojas abren hacia afuera.
- **Sentado:** pose de asiento que ya usan los vehículos (`MOVE_MODE.SEATED`), mirando hacia la puerta. Para ojos y cuerpo cuenta como agachado.

### 2.4 Qué se corrigió del piso y del modelo

- **Las cabinas atravesaban la losa:** el fondo bajaba a −0.11 m y la losa llega a 0.62 m. Ya pasaba antes de hacerlas más altas. Se subió toda la rueda 0.8 m; los soportes se estiran 5 %.
- **La losa no era piso:** el jugador pisaba a 0.24 m, hundido 38 cm en ella. Ahora es piso (`ferrisPlatformStrips`).
- **Solo la primera cabina podía abrir la puerta:** three.js numera los nombres repetidos (`cabin_door_left_1`…) y el cargador buscaba el nombre exacto.
- **Detrás de la puerta había vidrio:** la caja de vidrio era cerrada; al cargar se le quita la cara de la puerta.
- **No había banca:** se agrega una sencilla al cargar (`createFerrisBench`).

### 2.5 Qué trae el GLB y qué conviene mejorar

Sector: `gran-malecon-northern-sector.glb`. Medidas en el marco de la cabina: origen en el colgador, X a lo ancho de la rueda, Y arriba, Z hacia la puerta.

**Trae:** colgador, caja de vidrio (1.54 × 1.42 × 1.18 m), marco de techo y de piso (1.66 × 1.28 m) y dos hojas de puerta con bisagra (pivotes en x ±0.775, z 0.607).

**Falta o conviene cambiar** (no bloquea nada: hoy se suple por código):

| Pieza | Nodo sugerido | Medidas | Pivote |
|---|---|---|---|
| Cabina más grande | `ferris_cabin_NN` | interior libre 2.0 ancho × 2.05 alto × 1.7 fondo m | colgador, en (0, 0, 0) |
| Vidrio sin la cara de la puerta | `cabin_glass` | paredes de atrás y lados; hueco de 1.5 × 2.0 m al frente | centro del piso |
| Hojas a la altura nueva | `cabin_door_left`, `cabin_door_right` | 0.75 × 2.0 × 0.03 m cada una | en la bisagra, borde de afuera, abajo |
| Manija | `cabin_door_handle`, hija de la hoja derecha | 0.25 m de alto, a 1.0 m del piso | centro de la manija |
| Banca del fondo | `cabin_bench` | 1.5 × 0.45 (alto del asiento) × 0.4 m, espaldar hasta 0.9 m | centro, en el piso |
| Pasamanos (opcional) | `cabin_handrail` | a 0.95 m, por los lados | centro, en el piso |

El piso interior debe quedar a una sola altura en todas. Si la cabina crece, hay que avisar las medidas nuevas para ajustar `FERRIS_RIDE` (límites, asiento) y `cabinFloorOffsetY`.

### 2.6 Carrusel Veneciano

Sigue la misma lógica:

- para subir se comprueba la distancia vertical;
- al bajar se usa `groundUnder` para dejar al jugador en el suelo;
- las dos acciones emiten el estado.

**No se probó en el juego**, solo en código.

---

## 3. Mensajes de red

| Dirección | Mensaje | Contenido |
|---|---|---|
| C→S | `PLAYER_INTERACT_ATTRACTION` | `{ attraction: 'bascule' \| 'ferris' \| 'carousel', action, cabinIndex? }` |
| S→C | `ATTRACTION_STATE` | `{ elapsedSec, cabinDoorsOpen, riders, bascule }` |

---

## 4. Pruebas

- `test/maleconAttractions.test.js` (10/10 en verde). Cubre:
  - la validación de las acciones;
  - la máquina de estados del puente;
  - el puente en una partida:
    - operarlo desde la caseta y subirlo;
    - el jugador que está encima cae al agua;
    - el estado llega en el snapshot;
    - se baja y también baja solo;
  - la rueda: cabinas por encima de la losa, entrar caminando con la puerta abierta, moverse y sentarse, repetición del cliente, dar la vuelta, salir a la losa y dos por cabina;
  - soltar al jugador de la atracción al morir.
- `test/maleconMap.test.js` (24/24 en verde). Las pruebas del puente usan `commandBascule`, y la rueda usa una cabina que se puede abordar.

Para correrlas:

```powershell
node --test test/maleconAttractions.test.js test/maleconMap.test.js
```

### Prueba en el juego

- Servidor en `http://localhost:3100/?debug`, mapa Gran Malecón, modo Práctica.
- Consola F2: `ir levadizo`, o `ir cx cz`.

Capturas en `docs/`:

| Puente levadizo | Luna del Río |
|---|---|
| `atracciones_puente_caseta_aviso.jpg` | `atracciones_rueda_anden.jpg` |
| `atracciones_puente_plumas_aviso.jpg` | `atracciones_rueda_subido_3p.jpg` |
| `atracciones_puente_subido.jpg` | `atracciones_rueda_arriba_3p.jpg` |
| `atracciones_puente_bajado.jpg` | `atracciones_rueda_arriba_1p.jpg` |
| `atracciones_puente_vista_plumas.jpg` | `atracciones_rueda_bajado.jpg` |
| `atracciones_puente_vista_subido.jpg` | `atracciones_rueda_puerta_*.jpg`, `atracciones_rueda_sentado_*.jpg` |

---

## 5. Pendientes y avisos

- Falta probar el **Carrusel Veneciano** dentro del juego.
- `npm run check` no termina limpio por fallos ajenos a este trabajo:
  - lint se cae porque falta un archivo temporal de otra sesión (`_w.mjs`);
  - `tsc` da dos errores en `maleconMap.js(955)` (`p.tag`) y en `shared/physics/cover.js(157)`.
- En el `npm test` completo fallan pruebas de otras áreas:
  - `triggerDamageFlash`, luces, mortero y "tick programado";
  - los codecs fallan en la corrida completa, pero pasan solos.
- Nada de esto tiene commit ni push.
