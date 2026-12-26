# Las dos semanas del corte a Rust

Desde el 26-12-2026, `npm start` corre el servidor de Rust. Node se queda en el repositorio, a un comando, hasta que esta tabla cumpla lo de abajo. Después se puede borrar `server/` (etapa 5c del [plan](superpowers/plans/2026-12-25-fase5-corte-node.md)).

**El corte se hizo antes de la sesión con personas,** por decisión de quien dirige el proyecto. El plan pedía primero jugar [PRUEBA_LAN_RUST.md](PRUEBA_LAN_RUST.md) con 7 personas o más. Hasta el corte, el servidor de Rust solo se había jugado con jugadores automáticos y uno o dos navegadores. Las tablas de las fases 1 a 4 siguen abiertas.

## Volver a Node

```powershell
npm run start:node
```

Detén antes el de Rust con `Ctrl+C`: usan el mismo puerto. La partida en curso se pierde, pero nadie tiene que recargar: los navegadores vuelven solos a la sala. En el ensayo del 26-12-2026 tardaron 2 o 3 segundos desde que arrancó el otro servidor, en los dos sentidos.

El programa de escritorio solo trae el servidor de Rust. Para alojar con Node hay que usar el comando.

## Cada sesión

Una fila por sesión, **sin nombres**. Para tener el dato del ping, que todos entren con `?protowasm` en la dirección; al terminar, `npm run informes -- logs/errores-AAAA-MM-DD.log`.

- **Cierres:** las veces que el servidor se cayó solo.
- **Errores:** los del servidor en `logs/`, no los de los navegadores.
- **Volvió a Node:** sí o no, y por qué.

| Fecha | Modos y mapas | Personas | Partidas | Minutos | Cierres | Errores | Desconexiones | Ping p99 | Volvió a Node | Qué notaron |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | |

## Cuándo se cierra

En 14 días seguidos se cumple todo:

| Criterio | Pasa si |
| --- | --- |
| Uso | 4 sesiones o más, 10 partidas o más, y al menos una con 7 personas |
| Cobertura | Los cinco modos y los cuatro mapas, al menos una vez cada uno |
| Cierres del servidor | 0 |
| Errores del servidor en `logs/` | 0 sin explicar |
| Ping | p99 no peor que con Node en las partidas 1 y 2 de la guía |
| Fallos que Node no tenía | 0 abiertos |

Un fallo que Node no tenía se arregla con su prueba. Si obligó a volver a Node, los 14 días empiezan otra vez; si no, el conteo sigue.
