# Vehículos de tierra: bicicleta, moto TTR y Hummer (diseño)

Fecha: 2026-12-03 · Rama: `dev-dairo` · Estado: para aprobar

## Por qué

Hoja de ruta inspirada en CoD (caja al morir, paquete aéreo, Javelin, apoyo aéreo, **vehículos**). El mapa mide
640 × 640 m, tiene un río con 4 puentes y 2 vados, caminos entre los pueblos y montañas: a pie se tarda en cruzarlo y
la zona obliga a moverse. Los vehículos dan rotación rápida, juego en equipo (conductor + tiradores) y riesgo (se oyen
de lejos, se les puede disparar y explotan). El helicóptero queda para después.

## Objetivos

1. Tres vehículos de tierra con manejo distinto:
   - **Bicicleta** (1 plaza): silenciosa, lenta (≈ 9 m/s), sube cuestas suaves; no tiene vida propia: los tiros le
     dan al ciclista.
   - **Moto TTR** (2 plazas: piloto + parrillero): rápida (≈ 24 m/s), ágil, salta en lomas; frágil (≈ 350 de vida).
   - **Hummer** (4 plazas: conductor, copiloto y 2 atrás): ≈ 21 m/s, pesado, aguanta mucho (≈ 1500 de vida), los
     pasajeros disparan por las ventanas.
2. Conducir se siente inmediato (predicción en el cliente, como caminar) y es justo (el servidor manda).
3. Pasajeros que disparan desde su asiento; el conductor no dispara (en la moto y la bici tampoco el piloto).
4. Daño por balas y explosivos, explosión al destruirse (daña a quien esté dentro y cerca), choques que dañan.
5. Aparecen en puntos fijos del mapa, listos para usar.

## Fuera de alcance (por ahora)

Helicóptero; que los bots conduzcan (sí pueden dispararle a un vehículo y huir de uno que se les echa encima);
combustible; reparar; personalizar; modelos de Meshy (todo por código, se pueden cambiar después); atropellar con
física de muñeco de trapo (el atropello hace daño y empuja, sin ragdoll).

## Anti-objetivos (aunque funcione, sería un fracaso si…)

- Conducir con retraso o con tirones al corregir (por eso no se simula solo en el servidor).
- Un vehículo que atraviesa casas, árboles o rocas, o que se queda enterrado en el terreno.
- Que el Hummer sea un tanque invencible: los explosivos (Javelin, cohete, granadas) lo destruyen rápido.
- Bajar el rendimiento del servidor o pasarse del presupuesto de red (< 30 KB/s por cliente).

## Enfoques considerados

| Enfoque | Qué es | Contras |
|---|---|---|
| **A. Modo del controlador del jugador** (elegido) | Módulo compartido `vehicleController.js` determinista: las entradas del conductor (mismo canal `PLAYER_INPUT`) mueven el vehículo; el cliente predice y el servidor corrige como al caminar | Extender la predicción y la reconciliación del cliente |
| B. Solo en el servidor | El cliente manda entradas y dibuja lo que vuelve | 50–150 ms de retraso al volante: se siente mal |
| C. Cuerpo rígido con Rapier | Física realista de choques y vuelcos | Predecir y corregir cuerpos rígidos exige rebobinar Rapier: pesado y frágil; el resto del juego no es así |

Se eligió **A** (decisión de Dairo: "ve por lo recomendado").

## Diseño

### 1. Datos (`shared/vehicles.js`)

`VEHICLE_TYPES` con, por tipo: plazas (posición de cada asiento en el vehículo, cuál conduce y cuáles disparan),
dimensiones (largo, ancho, alto, círculos de colisión a lo largo del cuerpo), ruedas (posiciones, radio, recorrido de
suspensión), motor (velocidad máxima adelante/atrás, aceleración, frenada, giro máximo y su caída con la velocidad,
agarre lateral, freno de mano), vida, multiplicadores de daño y sonido. `VEHICLE_SPAWNS`: puntos fijos (≈ 14) junto a
pueblos, caminos y puentes (ver §6).

### 2. Física compartida (`shared/physics/vehicleController.js`)

Determinista, sin three.js ni DOM, mismo `dt` fijo que el jugador (`SIM_DT`). Modelo arcade "de ruedas que siguen el
terreno":

- Estado: posición, rumbo, velocidad (vector horizontal + vertical), velocidad de giro, inclinación (cabeceo y
  alabeo, suavizados), si toca suelo, temporizadores.
- Cada paso: la altura del terreno bajo cada rueda (`getTerrainHeightAt`, puentes y suelos de estructuras como hoy
  para el jugador) da el plano del chasis (cabeceo y alabeo) y si está en el aire. En el aire: gravedad y conservación
  de impulso (saltos en lomas; la moto gira un poco en el aire).
- Entradas: `moveZ` = acelerar/frenar/reversa, `moveX` = dirección, `JUMP` = freno de mano (derrape),
  `SPRINT` = turbo corto en el Hummer y la moto (con enfriamiento). La cámara (`yaw`) se mira libre y no gira el
  vehículo.
- Agarre: la velocidad lateral se amortigua según el agarre (menos con freno de mano, en barro y en la orilla del
  río), lo que da derrape controlable.
- Cuestas: por encima de una pendiente máxima (distinta por tipo) el vehículo pierde tracción y resbala hacia atrás.
- Agua: vadea hasta la profundidad de cada tipo (Hummer ≈ 1 m, moto ≈ 0,6 m, bici ≈ 0,5 m); más hondo se detiene,
  se ahoga el motor y los ocupantes deben bajar a nado.
- Colisiones: círculos a lo largo del cuerpo contra casas, árboles, rocas y troncos con la misma resolución de
  colisiones del jugador (`resolveSlidingHorizontal` y los colliders de la naturaleza); el choque quita la velocidad
  contra el obstáculo, deja deslizar a lo largo y, por encima de una velocidad, hace daño al vehículo. Entre
  vehículos y contra jugadores: separación por círculos en el servidor (atropello = daño según la velocidad relativa
  y empujón; los aliados en modo Equipos no reciben daño de atropello).
- Volcado: si el alabeo pasa de un límite, el vehículo vuelca y queda inutilizado hasta que alguien mantenga E cerca
  1,5 s para enderezarlo.

### 3. Subir, bajar y cambiar de asiento

- **E** cerca de un vehículo (≈ 2,5 m del asiento libre más cercano): subir. Si el asiento del conductor está libre
  se prefiere ese. Pide confirmación del servidor (como abrir una puerta); el cliente no se sube solo.
- **E** dentro: bajar por el lado del asiento (al lado libre más cercano si está bloqueado; si todo está bloqueado,
  por arriba). A más de 8 m/s bajar hace daño de caída según la velocidad.
- **B** dentro (tecla nueva, configurable en Ajustes → Controles): pasar al siguiente asiento libre. Las teclas 1–9
  siguen cambiando de arma (los pasajeros que disparan las necesitan).
- Al morir dentro, el cuerpo cae junto al vehículo.
- Estado del jugador nuevo: `PLAYER_STATE.VEHICLE` con `vehicleId` y `seat`.

### 4. Red y predicción

- **Conductor:** mientras conduce, `stepPlayer` delega en `stepVehicle` con las mismas entradas. Su posición es la del
  asiento. La reconciliación del cliente reusa el camino de hoy: el snapshot propio trae el estado del vehículo que
  conduce y `resimulateFromServer` lo vuelve a simular con los pasos sin confirmar (los campos internos del vehículo
  entran en `PREDICTION_CARRY_FIELDS`).
- **Servidor:** cada vehículo tiene dueño de entradas = su conductor; sin conductor, el servidor lo simula solo
  (frena hasta parar, cae por cuestas). Valida como hoy el presupuesto de movimiento (con la velocidad máxima del
  vehículo).
- **Snapshot:** sección nueva `vehicles` en `world_tick` (binaria, como la fauna): id, tipo, x/y/z, rumbo, cabeceo,
  alabeo, velocidad, vida, ocupantes por asiento, flags (motor, volcado, destruido). Por interés (solo cerca de algún
  humano o con ocupante humano) y a 20 Hz solo los que se mueven; los parados en fotogramas clave. El cliente los
  interpola con su reloj de snapshots.
- **Mensajes nuevos:** `VEHICLE_ENTER {vehicleId}`, `VEHICLE_EXIT`, `VEHICLE_SEAT {seat}`, `VEHICLE_FLIP {vehicleId}`
  (cliente → servidor, con sanitizador y límite de frecuencia); `VEHICLE_DESTROYED` (servidor → todos).

### 5. Disparar y daño

- Pasajeros con disparo: el arma sale por su ventana; el ángulo de giro desde el asiento está limitado (el techo y la
  cabina tapan). El disparo usa el mismo camino de hoy desde la posición del asiento.
- Balas y explosivos contra el vehículo: caja orientada por tipo para el impacto (compensación de latencia como con
  jugadores). Los ocupantes del Hummer están protegidos salvo por las ventanas (impacto en la ventana de un asiento =
  daño al ocupante); en la moto y la bici el piloto recibe los tiros normalmente.
- Explosivos: daño por radio al vehículo (×2,5 al Hummer, que es blindado contra balas, ×0,4 de balas).
- Destrucción: con vida 0, explosión (radio 6 m, daño a ocupantes y cerca), carcasa quemada 20 s y desaparece.
- Atribución de bajas: quien destruye el vehículo se lleva las bajas de los ocupantes que mueren en la explosión.

### 6. Dónde aparecen

Puntos fijos (≈ 14): Hummers junto a Salento, el Puesto Vigía Norte y el Fortín del Sur; motos en caseríos, fincas,
el Campamento Maderero y los puentes; bicicletas en los caminos y el Mirador. En práctica aparecen al lado del punto
de salida. Al empezar la partida cada punto saca su vehículo; los destruidos no reaparecen. En modo Equipos, cada
ronda reinicia los vehículos.

### 7. Modelos por código (`client/js/world/vehicleModels.js`)

Modelos procedurales a escala real con materiales toon del juego: Hummer (carrocería ancha con capó, parabrisas,
ventanas, llantas grandes, defensa), moto TTR de enduro (tanque, sillín, horquilla larga, guardabarros altos) y
bicicleta (cuadro de tubos, ruedas con radios). Ruedas como piezas que giran con la velocidad y viran con la
dirección; manubrio que gira. Una plantilla por tipo con geometría compartida; LOD simple (sin ruedas animadas lejos).

### 8. El jugador dentro

- Tercera persona: el soldado sentado (pose sentada por IK: manos al volante o al manubrio, pies en los pedales o
  estribos; el pasajero que dispara, en la ventana con el arma).
- Primera persona: cámara en el asiento; el conductor ve sus manos en el volante o el manubrio (sin arma); el pasajero
  que dispara usa su arma normal.
- Cámara: en tercera persona sigue al vehículo desde más lejos y más alta; en primera persona se puede mirar
  alrededor.
- HUD: velocidad, vida del vehículo, asiento y teclas (E bajar, B cambiar de asiento, Espacio freno de mano).

### 9. Sonido

Motor por tipo con tono según la velocidad (síntesis con el motor de audio actual), derrape, choque, pedaleo y cadena
de la bici, explosión. Los motores se oyen desde lejos (es el riesgo de usarlos).

## Restricciones

- Todo lo compartido sin three.js ni DOM, con tests en node (`npm run check` en verde).
- Presupuesto de red < 30 KB/s por cliente con 2 humanos y bots.
- Sin asignar memoria por paso en la física (como `playerZeroAlloc`).
- Mismo `SIM_DT` y mismas entradas que el jugador.

## Orden de entrega (cada una probada)

1. Datos, física compartida y tests (sin red): un vehículo que se maneja en el arnés de pruebas.
2. Servidor: vehículos en el mundo, subir/bajar/asientos, snapshot y mensajes.
3. Cliente: modelos, conducir con predicción, cámara y HUD; los demás lo ven.
4. Disparar desde los asientos, daño, choques, atropellos, explosión y volcado.
5. Sonido, puntos de aparición, modo Equipos y práctica.

## Decisiones que tomé yo (revisables)

- Las cifras (velocidades, vidas, profundidad de vadeo, 14 puntos de aparición, radio de la explosión).
- Teclas: E subir/bajar, B cambiar de asiento, Espacio freno de mano, Shift turbo.
- El conductor no dispara; en la moto el parrillero sí.
- Los vehículos destruidos no reaparecen en la partida.
- Bicicleta sin vida propia: el ciclista recibe los tiros y se cae con daño fuerte.

## Lo que queda al constructor

Forma exacta de los modelos, curvas de manejo (ajustar probando), detalles del HUD, sonidos concretos.
