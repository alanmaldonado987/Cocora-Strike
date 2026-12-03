# Paquete de suministros C-130 (diseño corto)

**Por qué:** como en CoD/Warzone, un premio disputado a mitad de partida que obliga a moverse. Segundo de los 5
proyectos; reutiliza la caja militar (2026-12-03-caja-militar-design.md) y luego traerá el apoyo aéreo.

**Qué:** cada cierto tiempo un C-130 cruza el mapa y suelta en paracaídas una caja militar con: un arma rara
(francotirador, M60, lanzacohetes o M2), una principal (fusil de asalto, AK, subfusil o escopeta) con cargador
lleno, 120 de munición, 5 vendas, 2 botiquines y 2 explosivos. Cae dentro del 55 % del radio de la zona segura y en
tierra firme. Aviso en pantalla, avión y punto de caída en el minimapa, humo verde 30 s al tocar suelo.

**Ritmo (decisión de quien construye, ajustable en AIRDROP_CONFIG):** el primero a los 150 s de que alguien
aterrice, luego cada 180 s, máximo 4 por partida. En práctica: a los 25 s y cada 75 s, para probarlo.

**Cómo:**
- Servidor (`server/room/airdrops.js`): decide ruta, altura (120 m sobre el punto) y tiempos; los anuncia una vez
  (`AIRDROP_INBOUND`, sin el contenido); al cumplirse `landInMs` crea la caja con `spawnCrate` y manda
  `AIRDROP_LANDED`.
- Cliente (`client/js/world/airdrops.js`): anima el avión (modelo `ac130_transport.glb`, la misma célula del C-130)
  y la caja con el paracaídas del juego con esos datos, sin más red. Su motor suena con el mismo bucle del avión.
- Quien entra a mitad de un vuelo no ve ese avión, pero sí la caja cuando aterriza.
