# Miras y postura en primera persona del arsenal nuevo (camino A, fase 1)

Fecha: 2026-12-05 · Rama: `feat/armas-cc0`

## Por qué

El arsenal nuevo (una versión por arma, packs CC0) se ve bien en el mundo, pero en primera persona apuntar falla en casi
todas las armas y las manos agarran mal. El usuario eligió arreglar el sistema actual arma por arma (camino A) y
empezar por **las miras**. La animación de recarga, la granada y curarse quedan para fases siguientes.

## Qué pasa hoy

- El apuntado (ADS) coloca el ojo sobre la **línea de mira** del arma. Las armas viejas la tenían medida a mano
  (`IRON_LINES` en `client/js/player/ironSights.js`). Las nuevas no, y `weaponAnchors.js` la adivina con lo más alto
  del modelo: la mira de la AWM, el asa de la M249, el cajón del AK. Resultado: arma descentrada, culata en la cara
  o media pantalla tapada.
- La AWM trae su propia mira telescópica pegada al modelo. Choca con la vista de mira del juego (círculo negro y zoom).
- Las ópticas que se recogen (punto rojo, holo, 3x…) se montan sobre un "riel" que también se adivina. En el AK la 3x
  queda mal puesta y tapa la vista.
- La postura sin apuntar (arma alta y apuntando al cielo) y las manos deformadas en la pistola **ya estaban así en
  `main`** con las armas viejas.

## Objetivo de esta fase

1. Apuntar con mira de hierro en las 8 armas de fuego (Makarov, .357, 870, MP5, M4A1, AK-47, AWM, M249): el alza y el
   punto de mira quedan alineados en el centro exacto de la pantalla, sin culata ni cajón tapando.
2. Ópticas recogidas bien montadas en cada arma que las acepta: el punto rojo, la holo y las de aumento quedan centradas
   y sin tapar la vista.
3. AWM: mira telescópica de fábrica que funciona con la vista de mira del juego (zoom 3x, 6x, 9x).
4. Postura sin apuntar más baja y horizontal, y la mano de apoyo bien puesta en el guardamanos de cada arma.

No entra en esta fase: animaciones de recarga con piezas móviles, granada (anilla y lanzamiento), curarse, brazos
nuevos.

## Cómo (decidido)

- **Ficha de mira por arma**, medida sobre la geometría real de cada modelo ya normalizado (origen en la empuñadura,
  cañón hacia +Z): alza (`rz`, `ry`), punto de mira (`fz`, `fy`) y desvío lateral (`x`) en `IRON_LINES`. Se miden con
  un script que lee las piezas con nombre cuando existen (la M249 trae `rear_ring` y `front_post`; la M4A1 trae
  `sight`) y, si no, el perfil superior del modelo. Se verifican con capturas del arnés `tools/fp_shots.mjs`.
- **Riel por arma** (`KITS`/`rail` de `ironSights.js`): zona y altura donde se montan las ópticas, y piezas de la mira de
  hierro que se pliegan o se ocultan al montar una óptica.
- **AWM**: se quita su mira del GLB al importarlo (`--drop`) y se monta la telescópica de fábrica del juego
  (`hunter_scope`, como hacía el francotirador clásico), así funcionan el zoom y el círculo negro.
- **Postura**: ajustar `FP_HIP_LONG`, `FP_HIP_PISTOL` y la inclinación del arma sin apuntar. Cuando la mano de apoyo
  medida caiga mal (en el cargador, en el tubo de gases), se corrige con un valor por arma.
- **Pruebas**: el test de líneas de mira (`test/ironSights.test.js`) vuelve a cubrir las 8 armas y se reactiva el test
  de recorte con una línea del arsenal nuevo. Se mantienen las capturas de antes y después para comparar.

## Lo que queda a criterio de quien lo construya

- Valores exactos de alivio del ojo (`EYE_RELIEF`) y de la postura sin apuntar, ajustados mirando las capturas.
- Si alguna arma necesita recortar una pieza que tape la línea (como hacía el AKM viejo con `trim`).

## Enfoques considerados

- **A. Arreglar el sistema actual arma por arma** (elegido): conserva los brazos de cada personaje y da resultados
  rápidos.
- **B. Brazos de primera persona aparte con animaciones hechas a mano**: la mejor calidad, pero exige animar cada arma
  en Blender y los brazos dejarían de ser los del personaje. Queda descartado por ahora.
- **Brazos CC0 de internet**: casi todos estilo PS1 y no coinciden con cada personaje. Descartado.
