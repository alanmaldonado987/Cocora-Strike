# Prueba en la LAN: movimiento en Rust

Con esta sesión el equipo decide si sigue la migración a Rust. Se juegan 5 partidas entre 7 personas o más, se graban en el servidor y cada navegador manda solo un resumen. La tabla de decisión está en [MIGRACION_RUST.md](MIGRACION_RUST.md), «Cierre de la fase 1».

**Privacidad.** Las grabaciones (`recordings/`) y el registro (`logs/`) tienen nombres de personas y direcciones de la red. Se quedan en el PC del servidor: no van a git, ni a un chat, ni a ningún servicio.

## Antes de empezar

- Un PC hace de servidor. Necesita Node y Rust instalados, y haber corrido `npm install` en la carpeta del juego.
- Todos juegan **desde el navegador** (Chrome o Edge), no con la aplicación instalada.
- No actualices el código (`git pull` ni ediciones) desde el paso 1 hasta terminar el paso 6: una grabación solo se repite bien con el mismo código, y los FPS se miden con el mismo que se jugó.
- Los comandos son de PowerShell y se corren en la carpeta del juego.

## 1. Compilar el WASM

```powershell
npm run wasm
```

- **Va bien si** termina con `WASM listo en shared\wasm`.
- **Si no:** si pide `wasm-bindgen-cli`, corre el comando `cargo install ...` que muestra. Si dice que falta el objetivo `wasm32`, corre `rustup target add wasm32-unknown-unknown`. Luego repite.

No te saltes este paso aunque ya exista `shared\wasm`: uno viejo no prueba el código de hoy.

## 2. Comprobar que todos entran

```powershell
npm start
```

1. La consola muestra líneas `En tu Red Wi-Fi / LAN: http://<IP>:3000`. Esa es la dirección para los demás.
2. Cada persona abre `http://<IP>:3000/?simwasm&protowasm&debug`, escribe su nombre (**el mismo toda la sesión y distinto del de los demás**) y entra.
3. El anfitrión (el primero que entró, con la corona) inicia una partida de Battle Royale de prueba.
4. Ya en la partida y después de caminar un poco, cada persona abre la consola del navegador (`F12`) y escribe:

```js
__cocoro.simWasm()
__cocoro.protoWasm()
```

- **Va bien si** en la primera `stats.steps` es mayor que 0 y `stats.failures` es 0, y en la segunda `stats.tables` es mayor que 0.
- **Si `stats` es `null`** o sale `[wasm] no se cargó el WASM`: repite el paso 1 y recarga con `F5`.
- **Si alguien no entra:** debe estar en la misma red que el servidor. En el PC servidor, permite Node en el Firewall de Windows para redes privadas. Desde el otro equipo debe abrir `http://<IP>:3000/health`.

Al terminar, detén el servidor con `Ctrl+C`.

## 3. Repartir los enlaces

Divide a las personas en dos grupos, A y B, lo más parejos posible. **El enlace cambia en cada partida**, para que en cada mapa haya personas con los dos. No lleves `&debug` en las partidas.

| Enlace | Grupo A | Grupo B |
| --- | --- | --- |
| `http://<IP>:3000/?simwasm&protowasm` | Partidas 1, 3 y 5 | Partidas 2 y 4 |
| `http://<IP>:3000/?simwasm=sombra&protowasm=sombra` | Partidas 2 y 4 | Partidas 1, 3 y 5 |

## 4. Jugar las 5 partidas grabadas

| Partida | Modo (botón «Cambiar») | Mapa | Bots |
| --- | --- | --- | --- |
| 1 | Battle Royale | Valle del Cocora | Sí |
| 2 | Battle Royale | Gran Malecón del Río | Sí |
| 3 | Resurgimiento | Pueblo atómico | De relleno |
| 4 | Resurgimiento | Pueblo atómico | De relleno |
| 5 | Resurgimiento | Carguero | De relleno |

En Battle Royale, el mapa se elige en «Mapa y Clima» y la cantidad de bots en el botón **Sala** de arriba. En Resurgimiento, el escenario se elige en el panel que abre ese modo (o «Configurar escuadras»).

Para **cada** partida:

1. Arranca un servidor nuevo que graba (así queda un archivo por partida):

   ```powershell
   $env:COCORA_GRABAR='1'; npm start
   ```

   Debe salir `[grabación] grabando la sesión en ...`. Si no sale, detén y repite: la partida no se está grabando.
2. Cada persona abre, en la misma pestaña, el enlace que le toca **en esa partida** (no basta con `F5`). El que organiza entra primero, para ser el anfitrión.
3. El anfitrión elige modo, mapa y bots, y pulsa **JUGAR**. Anota la hora.
4. Jueguen hasta el final, con la pestaña a la vista. Quien muera puede quedarse mirando.
5. Cuando **todos** vean la pantalla final, detén el servidor con `Ctrl+C`. Debe salir `[grabación] guardada: ...`. Si lo detienes antes, se pierden los resúmenes. En la partida 5, antes de detenerlo, todos recargan (`F5`): si a alguien se le cayó la pestaña, el aviso llega cuando vuelve a entrar.

Anota además a quién se le cortó la conexión y a qué hora (la consola muestra `[sala] se cortó <nombre>`), y a quién se le cerró el juego de golpe y por qué.

Si la consola avisa `[errores] no se puede escribir` (también en el paso 6), desde ahí se pierden los resúmenes: detén el servidor, revisa el permiso y el espacio en disco de la carpeta `logs\` y repite la partida.

El nombre del archivo en `recordings\` puede decir otro mapa: guíate por la fecha y la hora.

## 5. Revisar

Hazlo antes de que la gente se vaya: puede que haya que repetir una partida (como en el paso 4).

### Las grabaciones

Cambia `AAAA-MM-DD` por la fecha de la sesión:

```powershell
Get-ChildItem recordings\AAAA-MM-DD_*.cocorarec.gz | ForEach-Object { $_.Name; node tools/replay/replayWithRust.mjs "$($_.FullName)" --nativo; "codigo: $LASTEXITCODE" }
```

Necesita `cargo` (viene con Rust). La primera vez compila, y cada partida larga puede tardar varios minutos.

**Va bien si** cada grabación muestra `mapa igual en Rust`, una línea como esta y `codigo: 0`:

```
OK: <N> pasos en <T> ticks: 0 distintos, 0 por JS, 0 fallos (<s> s); Rust nativo: <N> pasos iguales
```

| Sale | Qué significa | Qué hacer |
| --- | --- | --- |
| `OK`, código 0 | Pasa | Nada |
| `FALLA` o `INCOMPLETA y FALLA`, código 1 | No pasa, o Rust nativo no se pudo usar, o el archivo no se puede leer | Guarda el archivo y copia la línea completa. No repitas la partida para taparlo |
| `INCOMPLETA`, código 1 | La grabación está cortada o dañada: solo se probó una parte y no cuenta | Guarda el archivo y juega otra vez esa partida |
| Código 2 | Comando mal escrito, archivo que no existe, o WASM que falta o no carga | Revisa el comando o repite el paso 1 |

### Los resúmenes de cada jugador

Cada línea `MEDIDA` del registro es **un tramo de una persona**, no una partida: quien recarga a la mitad deja dos. Sale al acabar, al salir y al cerrar la pestaña, si se jugó 60 s o más (con menos, solo si hubo fallas o diferencias).

En los comandos, cambia `AAAA-MM-DD` por la fecha de la sesión, `--desde` por la hora en que empezó la partida 1, `--hasta` por la hora en que acabó la 5 y `--personas` por cuántas personas jugaron. Así quedan fuera las pruebas y la medida de FPS. Si repiten una partida, `--hasta` pasa a ser la hora en que acabó esa. Las horas son del mismo día: jueguen sin pasar de la medianoche.

```powershell
node tools/replay/readReports.mjs logs\errores-AAAA-MM-DD.log --desde 19:00 --hasta 22:00 --personas 7
```

Muestra una tabla con las líneas (un `-` es un dato que no vino), cuántas dejó cada persona en cada modo y en cada mapa, los otros avisos de su navegador (cierres, congelamientos y errores) y los dos resultados. `AVISO: le falta <mapa>` no impide aprobar: anota por qué (murió antes del minuto, no jugó).

**Va bien si** dice `Predicción: PASA` y `Correcciones: PASA`.

| Sale | Qué significa | Qué hacer |
| --- | --- | --- |
| `Predicción: NO PASA` | Debajo está cada línea (hora y persona) y la regla que no cumplió | Anótalo tal cual. Una línea sin `pasos` quiere decir que el WASM no cargó: cuenta, no se descarta |
| `CIERRE DE GOLPE` debajo de `Predicción` | A esa persona se le cayó la pestaña y su resumen de ese tramo se perdió. La hora de la línea es la de cuando volvió a entrar | Mira «Cierres de golpe», más abajo |
| `solo 5 de 7 personas tienen líneas en wasm y en sombra` | A alguien le falta el informe en un modo (murió antes del minuto, no usó su enlace o cambió de nombre) | Jueguen otra partida con los enlaces que faltan |
| `Correcciones: NO PASA` | En promedio de los mapas, la mediana de `wasm` supera a la de `sombra` en más de 1 por minuto (un mapa donde `wasm` da menos cuenta como 0) | Anótalo: el criterio no pasa |
| `Correcciones: sin datos` o `pocos datos` | En uno de los cuatro mapas, un modo no tiene líneas, o tiene menos de 2 personas o de 5 minutos sumados (dice cuál y cuántos). También si a una línea le faltan datos | Revisa las horas de `--desde` y `--hasta`. Si están bien, jueguen otra vez ese mapa con los dos enlaces |
| `el registro no sirve: mira Predicción` | El registro se llenó o tiene una línea que no se entiende | Mira la fila de ese mensaje, más abajo |
| `AVISO: <mapa>: ... de más por minuto` | Ese mapa pasa de 1, aunque el promedio no | No impide aprobar: anótalo |
| `el registro se llenó: pueden faltar líneas` | El archivo pasó de 5 MB y el servidor dejó de escribir sin avisar. No pasa nada, tampoco los FPS | Mira qué errores lo llenaron, guarda el archivo, muévelo fuera de `logs\` y repite lo que se medía |
| `línea ... que no se entiende` | Una línea quedó mal escrita: no se sabe qué decía | Cópiala en el reporte; no la borres |
| `Uso: ...` o `No existe ...` | El comando quedó mal escrito | Revisa las opciones y la fecha del archivo |

**Cortes de conexión.** Si a alguien se le cortó (la consola mostró `[sala] se cortó <nombre>`), busca en la tabla la línea de esa persona en esa partida y copia su nombre y su hora. Repite el comando agregando un `--corte` por línea:

```powershell
node tools/replay/readReports.mjs logs\errores-AAAA-MM-DD.log --desde 19:00 --hasta 22:00 --personas 7 --corte "nombre@20:15:02"
```

El corte solo aparta esa línea de **Correcciones**. El resultado muestra cuáles apartó: comprueba que sean las que querías. Si dice `hay 2 líneas con esa persona y hora`, pon la opción dos veces.

**Cierres de golpe.** Averigua por qué se cerró. Solo si **no** fue el juego (se apagó el equipo, o se cayó antes de la sesión), agrega al comando `--explicado "nombre@20:15:02"`, uno por línea, con el nombre y la hora de la línea (si dice `sin nombre`, escribe eso), y anota el motivo. También muestra cuáles explicaste. Si no se sabe, no pasa.

## 6. Medir los FPS (un portátil)

Con el servidor normal (cierra la ventana anterior o corre `Remove-Item Env:COCORA_GRABAR`, y luego `npm start`) y **solo el portátil conectado**. Ojalá no sea el PC del servidor.

1. Abre `http://<IP>:3000/?protowasm&calidad=baja`, elige **Práctica** en el Valle del Cocora y pulsa **JUGAR**.
2. Al aterrizar, haz un recorrido de 2 minutos fácil de repetir, sin minimizar ni cambiar de pestaña.
3. `Esc` → **Abandonar partida** (confirma).
4. Abre `http://<IP>:3000/?simwasm&protowasm&calidad=baja` y haz **el mismo** recorrido.
5. Al final abre una vez `http://<IP>:3000/?calidad=auto` para quitar la calidad baja.

Los dos enlaces llevan `protowasm` porque sin parámetros no se manda ningún resumen. En el registro, la primera corrida sale con `modo: js` y la segunda con `modo: wasm`. Anota la hora en que empezaste. Las FPS no pasan de la frecuencia de la pantalla, así que un equipo rápido puede no mostrar diferencia.

Compara las dos corridas, con el nombre que usó el portátil y la hora en que empezaste:

```powershell
node tools/replay/readReports.mjs logs\errores-AAAA-MM-DD.log --fps "nombre" --desde 22:10
```

**Va bien si** dice `FPS: PASA`: el `fpsP5` con `?simwasm` es al menos el 95 % del otro. Si dice `FPS: sin datos`, el mensaje explica qué falta (las dos corridas, en calidad baja y en el mismo mapa): repite este paso. Si dice `la corrida wasm no vale`, el WASM no corrió o falló en ese portátil y se habría comparado JS contra JS: revísalo como en el paso 2 y repite las dos.

Con los resultados, llena la columna «Resultado» de la tabla en [MIGRACION_RUST.md](MIGRACION_RUST.md). Sin nombres.

## Lo que ya se probó y lo que falta

El 22-12-2026 se grabó un servidor real con 7 clientes automáticos (no personas) en 5 mapas, con reconexiones, pasajero, carrusel y bots: 0 diferencias. Falta probar con personas de verdad, una sola partida de 15 minutos y el navegador con 7 personas. En la partida 2, pidan a alguien que vaya de **pasajero** en un vehículo y que suba al **carrusel** del Malecón.
