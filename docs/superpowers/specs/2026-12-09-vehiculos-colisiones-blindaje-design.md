# Vehículos: atropello, animales y cabina blindada — diseño corto

Aprobado por Dairo el 2026-12-09 («si, continua»), tras revisar el comportamiento actual en una partida simulada.

## Problema (medido)
- Atropello: solo el primer golpe hace daño; después la víctima queda pegada al parachoques, empujada sin más daño.
- Animales: los vehículos los atraviesan (no hay choque).
- Hummer: las ventanas dejan pasar la bala al ocupante y el vidrio de un asiento vacío se traga la bala sin dañar el
  vehículo; los bots apuntan a la cabeza (altura del vidrio) y matan al conductor mucho antes de dañar el carro.
- Resistencia: Hummer ~170 tiros de rifle, helicóptero ~110: nunca llegan a estallar.

## Decisiones
1. Atropello: el golpe lanza a la víctima hacia el lado de la trayectoria (y algo hacia arriba), fuera del camino del
   vehículo, en lugar de arrastrarla. Daño como hoy: (v_rel − 4) × 9 (≈60 a 11 m/s, letal desde ≈16 m/s ≈ 60 km/h).
   Bots y jugadores igual; aliados del modo Equipos sin daño (como hoy).
2. Animales: mismo choque que los jugadores (apartar, lanzar y dañar con la misma fórmula); la muerte es la normal
   (botín del animal); el crédito es del conductor.
3. Cabina blindada: los asientos dentro de una cabina (`cabin: true`: los 4 del Hummer, piloto y copiloto del
   helicóptero) no reciben balas, salvo el pasajero que está disparando (último tiro hace < 1,5 s) por su ventana. Una
   bala que entra por una ventana sin nadie expuesto daña el vehículo. Moto, bici y bancas del helicóptero: el que va
   encima sigue expuesto. Los de dentro mueren al estallar, como hoy.
4. Resistencia: balas ×1 al Hummer (1500 de vida ≈ 68 tiros de rifle) y al helicóptero (1200 ≈ 55); moto sin cambio
   (350 ≈ 16). Explosivos sin cambio (×2,5 Hummer, ×2 helicóptero).

## Enfoques
- Elegido: ajustar las reglas del servidor existentes (choque por círculos, rayo contra la carrocería) y añadir
  `cabin` por asiento. Alternativa descartada: física de muñeco de trapo (no pedida, mucho más cara).

## No objetivos
Ralentizar el vehículo al atropellar, ragdoll, fuego antes de estallar, IA de bots para esquivar vehículos.
