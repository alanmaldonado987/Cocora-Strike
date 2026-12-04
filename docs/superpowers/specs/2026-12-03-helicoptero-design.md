# Helicóptero (AH-6 Little Bird) — diseño

Fecha: 2026-12-03 · Rama: `dev-dairo` · Se apoya en `docs/superpowers/specs/2026-12-03-vehiculos-tierra-design.md`.

## Intención

Completar los vehículos de la hoja de ruta (bicicleta, moto TTR, Hummer y **helicóptero**). Dairo confirmó el
planteamiento («confirmo, procede») sin fijar el papel del helicóptero; el papel que sigue es **decisión mía**:

- **Transporte de asalto para el escuadrón**, como en Warzone: cruzar el valle rápido, entrar a una zona desde
  arriba y que los pasajeros disparen desde las bancas. Lo vuela uno y lo pueden derribar todos.
- **Por qué así:** es lo que encaja con un battle royale de partidas cortas y con el resto del arsenal (Javelin,
  lanzacohetes, apoyo aéreo que viene después). Un helicóptero artillado dominaría la partida.

## Objetivos

- Un helicóptero que se vuela con el teclado sin práctica previa: despegar, avanzar, girar, aterrizar.
- Que lo use un escuadrón: 4 plazas (piloto, copiloto y una banca por lado); todos menos el piloto disparan.
- Que se pueda derribar con lo que ya hay (balas, cohetes, Javelin, granadas cerca de tierra) y que caiga y explote.
- Mismo sistema que los vehículos de tierra: subir/bajar con E, B cambia de asiento, predicción del piloto con
  reconciliación, tabla `vehicles` del `world_tick`, daño, explosión, carcasa, sonido, HUD.

## No-objetivos

- Armas propias del helicóptero (ametralladoras o cohetes montados).
- Física realista de rotor (colectivo, cíclico, par, autorrotación manual).
- Que los bots lo vuelen (sí le disparan, como a los demás vehículos).
- Otros modelos (Apache, Ka-52): el Apache sigue siendo solo los restos del mapa.

## Anti-objetivos (fallaría aunque funcione)

- Que sea un tanque volador: hay que poder bajarlo con un Javelin/lanzacohetes o con fuego sostenido del escuadrón.
- Que se quede flotando abandonado: sin piloto cae.
- Que volar dé náusea o se sienta flotante: el control debe responder enseguida y la cámara no debe balancearse.
- Que pase a través de casas o troncos.

## Enfoques considerados

| | Enfoque | Qué cuesta | Veredicto |
|---|---|---|---|
| **A** | **Vuelo arcade compartido** (`stepHelicopter` en `shared/physics/`, como `stepVehicle`): el piloto lo predice en el cliente y el servidor manda; misma reconciliación | Una física nueva (simple) y sus pruebas | **Elegido**: igual que los vehículos de tierra, controles inmediatos |
| B | Física de rotor realista (colectivo/cíclico/par) | Mucho más código y difícil de pilotar con teclado | Descartado: va contra «sin práctica previa» |
| C | Simulado solo en el servidor; el cliente interpola | Menos código, pero 100–150 ms de retraso en el mando | Descartado: se siente mal al pilotar |

## Diseño

### Modelo
- Portar `Modelos 3D/Aviones v1/generate-3d-aircraft-models/src/models/vehicles/AH6LittleBird.ts` a
  `Modelos 3D/ah6LittleBird.js` con las utilidades de `Modelos 3D/avionesShared.js` (como `ch47Transport.js`).
  Escala real (≈ 9,9 m con rotor, cabina ≈ 2 m de ancho).
- Añadir dos **bancas exteriores** (una por lado, sobre los patines) y los asientos de piloto y copiloto dentro.
- Piezas animables: rotor principal y de cola (giran con las rpm), disco difuminado a rpm altas.
- Puntos de agarre del piloto (cíclico y colectivo) para las manos en 1ª persona.

### Tipo `helicopter` en `shared/vehicles.js`
- Asientos: 0 piloto (no dispara), 1 copiloto (dispara por su lado), 2 banca izquierda, 3 banca derecha
  (disparan hacia su lado, arco ±100° y cabeceo más amplio hacia abajo: −1,1…+0,5 rad).
- Vida 1200; balas ×0,5; explosivos ×2. Ocupantes **expuestos** (puertas abiertas): se les puede dar directamente.
- Carrocería para tiros (cajas): cabina, botalón de cola. El rotor no recibe daño de balas.
- Puntos de aparición: **2 en el mapa** en zonas despejadas (helipuertos junto a Puesto Vigía Norte y Fortín del
  Sur) y **1 extra en práctica**. En el modo Equipos se reponen cada ronda.

### Vuelo (`shared/physics/helicopterController.js`, `stepHelicopter`)
- Controles del piloto (mismas entradas que el resto: `moveZ`, `moveX`, botones):
  - **W/S**: avanzar/retroceder (el morro se inclina, velocidad horizontal hasta 38 m/s ≈ 137 km/h hacia delante).
  - **A/D**: girar (guiñada).
  - **Espacio**: subir (hasta 8 m/s). **C** (agacharse): bajar (hasta 7 m/s). Sin nada: mantiene altura.
  - **Shift**: avance rápido (+20 %).
  - El ratón mira libremente (la cámara vuelve detrás si no se mueve, como en tierra).
- Motor: al sentarse el piloto los rotores arrancan; despega cuando llegan a régimen (≈ 2,5 s).
- Techo: 110 m sobre el terreno (y nunca por encima de la altura del avión de salto).
- **Sin piloto** (bajó, murió o se desconectó): pierde sustentación y cae (aceleración creciente hasta ~14 m/s).
- Aterrizar: con poca velocidad vertical (< 4 m/s) y poca inclinación se posa sobre el suelo o una azotea plana.
- Choques: el cuerpo es una cápsula; contra el suelo, troncos y casas (`colliders` con `minY/maxY`) se detiene y
  se daña como en tierra: `max(0, v − 6) × 25`. Golpe vertical fuerte al tocar suelo: `max(0, vy − 4) × 40`.
  Las copas de los árboles no chocan (solo los troncos). El rotor contra un obstáculo cercano = daño fuerte (×2).
- Borde del mapa: no sale de `WORLD_HALF − 3`.

### Bajar en el aire
- Por el lado libre del asiento. A más de 6 m del suelo el jugador cae con la opción normal de **abrir el
  paracaídas** (ya existe para azoteas y acantilados); más bajo, daño por caída normal.

### Combate
- Se le dispara como a cualquier vehículo (cajas orientadas con rumbo/cabeceo/alabeo, compensación de latencia).
- **Javelin**: puede fijar el helicóptero como blanco (hoy solo fija jugadores/puntos).
- Destruido en el aire: cae ardiendo y explota al tocar suelo (onda de 8 m); los ocupantes mueren con atribución al
  último que lo dañó. Carcasa 20 s.
- Atropello con los patines a ras de suelo: igual que en tierra (`vehicleCollisions`).

### Cliente
- Cámara de 3ª persona a 12 m y 3,5 m arriba; 1ª persona desde la cabina con las manos en los mandos.
- HUD: velocidad (km/h), **altura sobre el suelo (m)**, vida, asientos, aviso «sin piloto».
- Sonido: rotor sintetizado (golpeteo grave cuyo ritmo sigue las rpm), turbina aguda, alarma de daño (< 30 %).
- Polvo/ondas bajo el rotor cerca del suelo/agua (se reutilizan las partículas existentes).
- Avatares sentados: pose de silla (como en tierra); en las bancas, piernas colgando hacia fuera.

### Red
- Misma tabla `vehicles`. Se añade un campo `rotor` (0–1, rpm normalizadas) para que todos vean girar el rotor y
  oigan el motor; el resto ya viaja (x, y, z, rumbo, cabeceo, alabeo, velocidades, vida, ocupantes, flags).

## Restricciones

- Cliente y servidor usan la misma física (determinista con `SIM_DT`), sin asignar memoria por paso.
- Todo en español, CRLF en el repo del dispositivo, entrega sin comitear (Dairo comitea).
- Presupuesto de red: un helicóptero en vuelo no debe añadir más que un vehículo de tierra en marcha (~65 B/tick).

## Lo que queda al constructor

- Curvas exactas de aceleración, inclinación visual y amortiguación (que se sienta ágil sin oscilar).
- Ubicación exacta de los helipuertos (zona plana, sin árboles en 12 m).
- Detalles del port del modelo (materiales, LOD), el sonido y las partículas.

## Decisiones mías (para revisar)

1. Papel: transporte de asalto sin armas propias.
2. 4 plazas; el piloto no dispara.
3. 2 en el mapa + 1 en práctica.
4. Controles W/S/A/D + Espacio/C, ratón libre.
5. Sin piloto cae; bajar en el aire permite abrir paracaídas.
6. Vida 1200, balas ×0,5, explosivos ×2; ocupantes expuestos; el Javelin puede fijarlo.
