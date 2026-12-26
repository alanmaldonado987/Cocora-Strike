---
name: cocora-desarrollo
description: Forma de trabajar en CocoraStrike (convenciones, código limpio y cierre de una tarea). Úsala antes de escribir o cambiar cualquier código del juego (client/, shared/, tools/, test/, rust/), al arreglar un error, al agregar una función o al preparar un commit en este repositorio.
---

# Desarrollo en CocoraStrike

Esta skill es la forma común de trabajar en el proyecto, para que todos los desarrolladores y sus Claude escriban código que se vea igual. Las reglas del repositorio están en `CLAUDE.md` y mandan sobre esta skill; aquí va el *cómo*.

Para temas específicos, carga también:

| Si vas a… | Skill |
|---|---|
| Tocar red, sala, mapas o el cliente, o agregar algo de punta a punta | `cocora-arquitectura` |
| Agregar o actualizar una librería (npm o crate) | `cocora-dependencias` |
| Escribir o correr pruebas, o verificar en el navegador | `cocora-pruebas` |
| Tocar `rust/` o algo de `shared/` que ya tiene puerto en Rust | `cocora-rust-paridad` |
| Usar o agregar modelos 3D, texturas o animaciones | `cocora-assets-3d` |

## Antes de cambiar algo

1. Lee `CLAUDE.md`, sobre todo la tabla «Si tocas esto, revisa esto otro». Lo que se rompe al cambiar un archivo casi nunca está en ese mismo archivo.
2. Revisa `git status`. Puede haber trabajo sin commit de otros chats: no lo toques ni lo reviertas (`checkout`, `restore`, `reset`, `stash`, `clean`).
3. Vuelve a leer el archivo justo antes de editarlo; otro chat pudo cambiarlo.
4. El servidor está en `rust/`. Una regla que solo decide el servidor va en `rust/cocora-sala`, con su prueba en `src/pruebas/`. Lo que el cliente también calcula (movimiento, mapas, armas) va en `shared/` y en su puerto de Rust, con la misma cuenta (skill `cocora-rust-paridad`).
5. Si vas a tocar `rust/` con `npm run dev` corriendo, mira si hay alguien jugando: el servidor se reinicia y saca a todos.

## Convenciones de código

**Idioma.** Comentarios, documentación, mensajes de prueba, commits y textos de la interfaz van en español (Colombia). En JavaScript los identificadores van en inglés (`damageContainersByBlast`, `resetContainers`). En `rust/` los identificadores van en español (`Escenario::generar`, `cubierta_libre`). Sigue lo que ya usa el archivo.

**Módulos.** Solo ES modules (`import`/`export`), con `"type": "module"`. El cliente no tiene empaquetador: importa por rutas relativas con `.js` y por el import map de `client/index.html`.

**Encabezado de cada archivo.** La primera línea es la ruta (`// client/js/world/containers.js`). Debajo, de una a cuatro líneas sobre qué hace el módulo y con qué se conecta.

**Tipos.** Todo `shared/` lleva `// @ts-check` y JSDoc (`@param`, `@returns`, `@typedef`), y se valida con `npm run typecheck`. No hay TypeScript en el código: no agregues archivos `.ts`.

**Comentarios.** Explican el *por qué*, el sentido de una cifra o lo que se rompe si se cambia, no lo que la línea ya dice. Cada constante con unidad lleva su comentario (`/** Daño a quien queda debajo de un contenedor que cae. */`).

**Constantes.** Van en `UPPER_SNAKE_CASE`, al principio del módulo o en `shared/config.js` si las usan varios. Los objetos de catálogo llevan `Object.freeze`. No pongas números mágicos en la lógica.

**Estilo.** ESLint (`eslint.config.js`) exige `eqeqeq` (se permite `== null`), `prefer-const` y `catch` vacío solo con un motivo. No hay Prettier: respeta el formato del archivo y **no reformatees código ajeno**. Los cambios de formato mezclados esconden el cambio real y chocan con otros chats.

## Código limpio en este proyecto

- **Funciones pequeñas con un solo propósito.** Una función que hace dos cosas se parte. Prefiere retornos tempranos a `if` anidados.
- **Módulos por tema.** Si un archivo crece demasiado, se parte por tema, como `rust/cocora-sala/src/*.rs` o `client/js/world/*.js`. No se hacen archivos `utils.js` genéricos.
- **Sin duplicar.** Antes de escribir un ayudante, busca si ya existe en `shared/` (por ejemplo `shared/math.js`, `shared/detMath.js` o `shared/spatial.js`). Si el cliente y el servidor necesitan la misma regla, va en `shared/`.
- **Nombres que dicen qué es.** Nada de `data`, `tmp`, `obj` ni `handle2`. Los booleanos se escriben como pregunta (`isOpen`, `onDeck`, `hayWasm`).
- **Sin efectos escondidos.** Una función de consulta no modifica el estado. Las mutaciones de la partida pasan por la sala (`GameRoom`).
- **Errores.** Valida en el borde (`rust/cocora-server/src/limpieza.rs` para lo que llega por red) y confía en los datos internos. No tragues excepciones: si un `catch` queda vacío, comenta por qué.
- **YAGNI.** No agregues opciones, banderas ni capas «por si acaso». Haz lo que pide la tarea.
- **Rendimiento.** El juego debe ir a 60 FPS en portátiles. En el bucle de dibujo y en el `tick` no crees objetos por cuadro: reutiliza vectores y arreglos. Lo repetido se dibuja con `InstancedMesh`. Los trabajos largos se reparten con generadores (`function*` con `yield`) o con `client/js/core/slicedWork.js`.

## Reglas de mapas que más se rompen

- Escribe `map.waterLevel ?? WATER_LEVEL` y `map.worldHalf ?? WORLD_HALF`. Nunca uses la medida fija del Cocora.
- Usa `isMaleconMapId(map.mapId)` y `isScenarioMapId(...)` para lo propio de cada mapa.
- En `shared/`, `Math.sin`, `cos`, `tan`, `pow`, `exp`, `atan2`, `atan`, `asin`, `acos` y `**` están prohibidos: usa `dsin`, `dcos`, `dtan`, `dpow`, `dexp`, `datan2`, `datan`, `dasin` y `dacos` de `shared/detMath.js`. `log`, `log2`, `log10`, `log1p`, `expm1`, `sinh`, `cosh`, `tanh` y `cbrt` también están prohibidos y no tienen versión determinista: pórtalos a `detMath.js` si los necesitas.
- No edites a mano los `*.data.js`: corre su herramienta (tabla en `CLAUDE.md`).

## Cerrar una tarea

1. Corre las pruebas del área (la tabla de `CLAUDE.md` dice cuáles) y `npm run lint`. Si tocaste `shared/`, corre también `npm run typecheck`. Antes de un commit grande, corre `npm run check`.
2. Si el cambio se ve en el juego, verifícalo en el navegador (skill `cocora-pruebas`).
3. Actualiza `CAMBIOS.md`: una sección numerada nueva, o la del tema. Si cambió una dependencia entre archivos, agrega la fila en `CLAUDE.md`.
4. Cierra el navegador y los servidores que abriste.
5. **No hagas commit ni push si no te lo piden.** Cuando te lo pidan:
   - el mensaje va en español, con un título que dice qué cambia para el juego o para el proyecto (`Corrige la pantalla congelada al ver a otro jugador con el RPG-7`), y un cuerpo con viñetas si hace falta;
   - agrega solo tus archivos, con `git add <ruta>`, nunca `git add -A`;
   - nunca subas `Modelos 3D/`, `assets/` de la raíz, `.agent/`, `.claude/launch.json`, `.claude/settings.local.json` ni las capturas de `docs/`.
