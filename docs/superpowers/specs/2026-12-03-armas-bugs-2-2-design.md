# Armas: los 7 problemas de la sección 2.2 del prompt de armas

Origen: prompt de armas que pasó otro dev (miras, rieles, manos, recargas, granada, óptica de cazador, agarre en 3ª
persona). Dairo eligió atacar solo los 7 problemas de la sección 2.2, en este orden, una entrega probada por punto.

## Decisiones

- **Modelos por código** (geometría de three.js con medidas reales), como las armas v2. No se usa Meshy: hace piezas
  pequeñas imprecisas, sin sockets ni huesos, y quedan pocos créditos. No se generan GLB.
- **"Rifle de cazador"** = la variante clásica (v1) del francotirador: lleva la telescópica de cazador 3–9x.
- **Calidad**: todo lo nuevo funciona igual en `baja`; nada se crea por fotograma.

## Orden y alcance

1. **Miras.** 10 modelos con silueta propia y a tamaño real (no se encogen con la escala del arma): punto rojo de
   tubo, réflex abierta, holográfica de caja, 1.5x y 2x prismáticas abiertas, 2.5x, 3x, 4x tipo ACOG con fibra,
   nocturna con iluminador IR y telescópica de cazador 3–9x40. En las de 1x y las abiertas, la retícula se dibuja en
   el vidrio proyectada al infinito (shader): queda fija sobre el blanco aunque el arma se balancee y se sale del vidrio
   si el ojo no está alineado; la holográfica solo se ve dentro de su caja de ojo. Las cerradas (2.5x+) siguen con la
   máscara del HUD. Tiempo de apuntado extra por mira y sensibilidad al apuntar por relación de tangentes del FOV.
   Cazador: zoom 3x/6x/9x con la tecla de zoom.
2. **Rieles y miras de hierro** propias por arma; las abatibles se pliegan al montar una óptica.
3. **Manos con 5 dedos** sobre los brazos actuales (los huesos de "manopla" se ocultan) y el mismo agarre en 3ª persona.
4. **Recargas**: táctica frente a vacía (`reloadEmptyMs`), cerrojo del francotirador, escopeta cartucho a cartucho
   interrumpible y revólver.
5. **Granada**: la mano de apoyo quita la anilla, que cae.

## Fuera de alcance (por ahora)

PiP en las ópticas, botín con rareza, silenciadores, efectos de disparo por arma y balística nueva (fases 6–9 del
prompt). Mostrar la mira de OTROS jugadores en 3ª persona necesita sincronizarla por red: se evalúa en el punto 3.
