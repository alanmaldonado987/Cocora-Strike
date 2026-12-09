# Primera persona con packs animados (brazos + arma por arma)

Fecha: 2026-12-05 · Rama: `feat/armas-cc0` (local)

## Por qué

En primera persona los brazos se ven bugueados: hoy se usan los brazos del cuerpo entero con IK genérico. El usuario
quiere el nivel de un shooter moderno (CS2, Valorant, el AK de three-fps): manos de 5 dedos que agarran bien, disparo,
recarga sacando el cargador de verdad, todo fluido. Encontró packs de primera persona animados en Sketchfab con licencia
CC-BY 4.0 (legales dando crédito).

## Qué entra

| Ranura | Pack (autor, CC-BY 4.0) | Animaciones |
|---|---|---|
| `assault_rifle` (M4A1) | M4 - FPS Weapon Animations Pack v1 (BarcodeGames) | Draw, Fire, Reload, Reload_Empty, Holster |
| `rifle` (AK-47) | AKM reload animation (Vlasov Daniil) | Reload; quieto, sacar y disparo se completan por código |
| `pistol` | animated pistol (DJMaesen) | todas en una línea de tiempo → se cortan |
| `revolver` | revolver animated (DJMaesen) | ídem |
| `shotgun` | shotgun animated (DJMaesen; se elige la mejor de las 2) | ídem |
| `smg` | fps animated smg (DJMaesen) | ídem |
| `sniper` | sniper animated (DJMaesen) | ídem |

Fuera de esta fase: armas pesadas (M249, M2, RPG, Javelin, mortero, tatuco), lanzables y armas blancas siguen con el
sistema actual; los cuchillos (DJMaesen) van en la fase de armas blancas. Brazos con la ropa de cada personaje: fase
siguiente (retexturizado con Meshy).

## Decisiones

- **En primera persona va el arma del pack** (decidido por el usuario): el agarre y la recarga ya están hechos por el
  animador. En tercera persona, otros jugadores y suelo siguen nuestras armas.
- **Optimización por pack** (herramienta en `tools/`): escala a metros, texturas a 1024 (normal/metal 512), compresión
  meshopt, simplificar solo si pasa de ~30 k triángulos, materiales a metal/rugosidad; clips cortados por tramos con
  nombres de juego (`draw`, `idle`, `fire`, `reload`, `reload_empty`, `holster`, `inspect` si existe). Meta ≤ 3 MB
  por pack.
- **Carga diferida**: cada pack se carga al equipar o recoger esa arma por primera vez; mientras tanto se usa el
  viewmodel actual. La carga inicial del juego no crece.
- **Encuadre**: la cámara del pack (si la trae) o una pose medida, con el arma abajo a la derecha como en las
  referencias del usuario.
- **Estados de juego → clips**: sacar al cambiar de arma, quieto en bucle con balanceo al caminar/correr, disparo por
  cada tiro (más el retroceso actual), recarga normal o en vacío según `reloadPlan`, ajustando su velocidad a
  `WEAPONS[id].reloadMs` para no romper la jugabilidad del servidor.
- **Apuntar (ADS)**: se mide la línea de mira del arma del pack (como `IRON_LINES`) y el rig entero se mueve para
  centrarla; las ópticas se montan en el riel medido del arma del pack.
- **Fogonazo y trazadora**: desde la boca del arma del pack (`getMuzzleWorld`).
- **Créditos**: cada pack en `client/assets/models/CREDITOS.md` con título, autor, enlace y licencia.

## Éxito

Cada una de las 7 armas en primera persona: sacar, quieto, disparar y recargar con las manos agarrando bien, sin brazos
torcidos ni cortes visibles, apuntado centrado, sin bajar los FPS en el PC del usuario (gráfica integrada).

## Enfoques considerados

- **Packs con su propia arma (elegido).**
- Packs con nuestras armas: reajustar el agarre de cada clip, con riesgo de dedos atravesando el arma.
- Brazos FPS 2.0 con animación por código (prueba hecha en `/fprig3`): funciona, pero low-poly y de menor calidad.
- Animaciones de cuerpo entero de Meshy (prueba hecha): sirven para tercera persona, se ven mal en primera persona.
