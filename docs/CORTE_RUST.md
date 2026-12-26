# Las primeras sesiones con el servidor de Rust

Desde el 26-12-2026, `npm start` corre el servidor de Rust, y ese mismo día se borró el de Node (`server/`), por decisión de quien dirige el proyecto. El plan pedía antes una sesión con 7 personas o más y dos semanas de uso: **ninguna de las dos se hizo.** Hasta ahora, el servidor de Rust solo se ha jugado con jugadores automáticos y uno o dos navegadores.

Por eso esta tabla sigue sirviendo: dice cómo va con gente. Las tablas de las fases 1 a 4 también siguen abiertas ([PRUEBA_LAN_RUST.md](PRUEBA_LAN_RUST.md)).

## Si algo falla

Ya no se puede volver a Node con un comando. Un fallo se arregla en `rust/`, con su prueba. Si hay que jugar mientras tanto, el último commit con el servidor de Node es `dcc2217`: se saca en otra carpeta, sin tocar esta, y ahí se corre `npm install` y `npm run start:node`. Los jugadores entran por el navegador; los programas de escritorio y los navegadores abiertos deben recargar, porque el juego puede ser otro.

## Cada sesión

Una fila por sesión, **sin nombres**. Para tener el dato del ping, que todos entren con `?protowasm` en la dirección; al terminar, `npm run informes -- logs/errores-AAAA-MM-DD.log`.

- **Cierres:** las veces que el servidor se cayó solo.
- **Errores:** los del servidor en `logs/`, no los de los navegadores.

| Fecha | Modos y mapas | Personas | Partidas | Minutos | Cierres | Errores | Desconexiones | Ping p99 | Qué notaron |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | |

## Cuándo se da por bueno

En 14 días seguidos se cumple todo:

| Criterio | Pasa si |
| --- | --- |
| Uso | 4 sesiones o más, 10 partidas o más, y al menos una con 7 personas |
| Cobertura | Los cinco modos y los cuatro mapas, al menos una vez cada uno |
| Cierres del servidor | 0 |
| Errores del servidor en `logs/` | 0 sin explicar |
| Ping | Se anota el p99. Ya no hay un servidor de Node con qué compararlo |
| Fallos del servidor sin arreglar | 0 abiertos |

Un fallo del servidor se arregla con su prueba. Si interrumpió una partida, los 14 días empiezan otra vez; si no, el conteo sigue.
