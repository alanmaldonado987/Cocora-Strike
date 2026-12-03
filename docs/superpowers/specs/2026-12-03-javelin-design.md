# Lanzamisiles Javelin

Tercer proyecto de la tanda inspirada en CoD (después de la caja militar y el paquete aéreo).

## Qué es

Lanzamisiles guiado de ataque desde arriba. Hay que fijar el blanco con la mira antes de disparar: así es en CoD
y lo distingue del lanzacohetes (que dispara en línea recta sin fijar).

## Cómo se juega

- **Dónde sale:** botín raro (2 copias por partida, como las otras pesadas) y en el paquete aéreo.
- **Slot:** 8 (pesadas), igual que el lanzacohetes, la M60, la M2, el mortero y el tatuco.
- **Munición:** 1 misil en el tubo y reserva propia (2 al cogerlo).
- **Fijar:** con clic derecho se apunta. Hay que mantener el blanco en el centro unos 1.4 s.
  - Mientras fija, cuatro esquinas grises se cierran sobre el centro y suena un pitido cada vez más rápido.
  - Al fijar, las esquinas se ponen rojas, aparece «FIJADO» y el tono se vuelve continuo.
  - Un jugador a la vista cerca del centro tiene prioridad. Si no hay, se fija el punto del terreno o del edificio
    que esté bajo la mira.
  - Distancia válida: de 18 m a 320 m. No se fija el muro del borde del mapa.
- **Disparar sin fijar:** no sale el misil. Suena un pitido grave y aparece un aviso de cómo fijar.
- **Vuelo:** el misil sale hacia arriba y sube hasta una cumbre a un tercio del camino. Luego cae en picada sobre el
  blanco. La cumbre está hasta 42 m por encima, menos en tiros cortos.
  - Si se fijó a un jugador, el misil lo persigue aunque se mueva.
  - Si se fijó un punto, el misil va a ese punto.
- **Daño:** explosión de 160 de daño en 8 m de radio, al impactar.

## Servidor (autoridad)

- `sanitizeLockTarget` en `server/room/combat.js` valida el blanco que envía el cliente:
  - que el punto sea finito;
  - que esté a la distancia permitida desde los ojos;
  - que se vea desde los ojos (con medio metro de margen antes de la superficie).
  - El jugador fijado tiene que estar vivo y a menos de 6 m del punto. Si no vale, el disparo se ignora.
- `launchHeavyProjectile` crea el misil con fase de subida. `steerGuided` gira su velocidad poco a poco (no la
  teletransporta) hacia la cumbre y después hacia el blanco.
- Los bots no fijan: disparan a donde apuntan, el misil va a ese punto y su distancia preferida es 50 m.

## Cliente

- `shared/javelinLock.js` contiene la lógica pura del fijado, que también ejercitan los tests.
- `client/js/ui/javelinHud.js` dibuja la retícula.
- `weapons.js#updateJavelinLock` actualiza el fijado y bloquea el disparo hasta fijar.
- El modelo es de Meshy: `client/assets/models/weapons/javelin.glb`, unos 3k triángulos. Se lleva al hombro, como el
  lanzacohetes.

## Pendiente / decisiones mías

- El fijado no exige quedarse quieto. El tiempo de fijado (1.4 s) y la cumbre (42 m) son ajustables en
  `JAVELIN_LOCK` y `EXPLOSIVES.javelin`.
- No hay aviso para la víctima («misil entrante»). Se puede añadir con el apoyo aéreo (proyecto 4), que también lo
  necesita.
