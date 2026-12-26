# Prueba en la LAN: movimiento y servidor en Rust

Con esta sesión el equipo decide si cierra las fases 1 a 4 de la migración a Rust. Se juegan 5 partidas entre 5 y 7 personas para las fases 1 y 2. Para la fase 3 son cuatro más, con 7 personas o más («7. Las partidas de la fase 3»), y para la fase 4, dos («8. Las partidas de la fase 4»); pueden ser otro día. Se graban en el PC que hace de servidor, y cada navegador manda solo un resumen. Las tablas de decisión están en [MIGRACION_RUST.md](MIGRACION_RUST.md): «Cierre de la fase 1», «Tabla de salida de la fase 2» (en «Fase 2f»), «Tabla de salida de la fase 3» (en «Fase 3g») y «Tabla de salida de la fase 4» (en «Fase 4»).

Reserven unas dos horas para las cinco primeras, otra hora y media para las de la fase 3 y tres cuartos de hora para las de la fase 4: 5 partidas de entre 10 y 20 minutos y la revisión, que se hace antes de que la gente se vaya.

**Ya no hay con qué comparar.** El servidor de Node se borró el 26-12-2026, antes de esta sesión. Las filas de las tablas que pedían «no peor que con Node» se llenan con la medida y se juzgan jugando: ¿se siente bien? Quien quiera la comparación puede sacar el commit `dcc2217` en otra carpeta y correr ahí `npm run start:node`.

**Privacidad.** Las grabaciones (`recordings/`) y el registro (`logs/`) tienen nombres de personas y direcciones de la red. Se quedan en el PC del servidor: no van a git, ni a un chat, ni a ningún servicio.

## Antes de empezar

- Un PC hace de servidor. Necesita Node y Rust instalados, y haber corrido `npm install` en la carpeta del juego.
- Todos juegan **desde el navegador** (Chrome o Edge), no con la aplicación instalada.
- No actualices el código (`git pull` ni ediciones) desde el paso 1 hasta terminar el paso 6: una grabación solo se repite bien con el mismo código, y los FPS se miden con el mismo que se jugó.
- La sesión se juega con el código del 26-12-2026 o uno más nuevo (la segunda unión con `main` y las grabaciones versión 6). Las grabaciones de antes no valen: guardaban menos datos y las armas eran otras. Al repetirlas sale `grabación de una versión anterior (v1): no se puede comparar`.
- Los comandos son de PowerShell y se corren en la carpeta del juego.

## 1. Compilar

Primero el WASM, que es lo que corre en los navegadores:

```powershell
npm run wasm
```

- **Va bien si** termina con `WASM listo en shared\wasm`.
- **Si no:** si pide `wasm-bindgen-cli`, corre el comando `cargo install ...` que muestra. Si dice que falta el objetivo `wasm32`, corre `rustup target add wasm32-unknown-unknown`. Luego repite.

Después, el servidor de Rust:

```powershell
cargo build --release -p cocora-server --manifest-path rust/Cargo.toml
```

- **Va bien si** termina con ``Finished `release` profile``. La primera vez tarda varios minutos.
- **Si no:** si no encuentra `cargo`, abre una consola nueva después de instalar Rust. Si pide un compilador de C++, instala las «Herramientas de compilación de Visual Studio» con el desarrollo para escritorio con C++.

No te saltes este paso aunque ya exista `shared\wasm` o el `.exe`: uno viejo no prueba el código de hoy.

## 2. Comprobar que todos entran

```powershell
$env:HOST='0.0.0.0'; $env:PORT='3000'; .\rust\target\release\cocora-server.exe
```

1. Si Windows pregunta si deja que `cocora-server` use la red, decide quien aloja; sin ese permiso los demás no entran. El permiso vale para un tipo de red, y tiene que ser el de la red en que están: mira cuál es con el comando de abajo. Si la pregunta no salió o alguien la canceló, búscalo en «Permitir una aplicación a través de Firewall de Windows» y marca esa misma columna («Privada» o «Pública»).

   ```powershell
   Get-NetConnectionProfile | Select-Object InterfaceAlias, NetworkCategory
   ```

   Si la red es de confianza y sale `Public`, lo mejor es cambiarla a privada (Configuración → Red e Internet → propiedades del Wi-Fi) y permitir el servidor solo en redes privadas.
2. La consola muestra líneas `en la red local: http://<IP>:3000`. La primera es la buena para los demás; las de adaptadores virtuales salen al final.
3. Cada persona abre `http://<IP>:3000/?simwasm&protowasm&debug`, escribe su nombre (**el mismo toda la sesión y distinto del de los demás**) y entra.
4. El anfitrión (el primero que entró, con la corona) inicia una partida de Battle Royale de prueba.
5. Ya en la partida y después de caminar un poco, cada persona abre la consola del navegador (`F12`) y escribe:

```js
__cocoro.simWasm()
__cocoro.protoWasm()
```

- **Va bien si** en la primera `stats.steps` es mayor que 0 y `stats.failures` es 0, y en la segunda `stats.tables` es mayor que 0.
- **Si `stats` es `null`** o sale `[wasm] no se cargó el WASM`: repite el paso 1 y recarga con `F5`.
- **Si alguien no entra:** debe estar en la misma red que el servidor. Revisa el permiso del firewall (punto 1). Desde el otro equipo debe abrir `http://<IP>:3000/health`.

`HOST` y `PORT` quedan puestos mientras no cierres esa consola. Detén el servidor con `Ctrl+C`.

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

Si después de la quinta sobra tiempo, sigan con las de la fase 3 (paso 7). No cuentan para las tablas de las fases 1 y 2: al leer los informes de estas, déjalas por fuera con `--hasta`.

En Battle Royale, el mapa se elige en «Mapa y Clima» y la cantidad de bots en el botón **Sala** de arriba. En Resurgimiento, el escenario se elige en el panel que abre ese modo (o «Configurar escuadras»).

Para **cada** partida:

1. Arranca un servidor nuevo que graba (así queda un archivo por partida):

   ```powershell
   $env:COCORA_GRABAR='1'; $env:HOST='0.0.0.0'; $env:PORT='3000'; .\rust\target\release\cocora-server.exe
   ```

   Debe salir `[grabación] grabando la sesión en ...`. Si no sale, detén y repite: la partida no se está grabando.
2. Cada persona abre, en la misma pestaña, el enlace que le toca **en esa partida** (no basta con `F5`).

   Una pestaña abierta vuelve a entrar sola al servidor nuevo, así que puede quedar de anfitrión cualquiera. La corona junto al nombre dice quién es. Si no la tiene el que organiza, quien la tenga abre el botón **Sala** y pulsa **Líder** junto a su nombre.
3. El anfitrión elige modo, mapa y bots, y pulsa **JUGAR**. Anota la hora.
4. Jueguen hasta el final, con la pestaña a la vista. Quien muera puede quedarse mirando.
5. Cuando **todos** vean la pantalla final, detén el servidor con `Ctrl+C`. Debe salir `[grabación] guardada: ...`. Sale también una línea `[ticks] ...`: cópiala, va en la tabla de la fase 2. Si lo detienes antes, se pierden los resúmenes. En la partida 5, antes de detenerlo, todos recargan (`F5`): si a alguien se le cayó la pestaña, el aviso llega cuando vuelve a entrar.

Anota además a quién se le cortó la conexión y a qué hora (la consola muestra `[sala] se cortó <nombre>`), y a quién se le cerró el juego de golpe y por qué.

Si la consola avisa `[errores] no se puede escribir` (también en el paso 6), desde ahí se pierden los resúmenes: detén el servidor, revisa el permiso y el espacio en disco de la carpeta `logs\` y repite la partida.

El registro de todas queda en `logs\errores-AAAA-MM-DD.log`. El nombre del archivo en `recordings\` puede decir otro mapa: guíate por la fecha y la hora.

## 5. Revisar

Hazlo antes de que la gente se vaya: puede que haya que repetir una partida (como en el paso 4).

### Las grabaciones

Cambia `AAAA-MM-DD` por la fecha de la sesión:

```powershell
Get-ChildItem recordings\AAAA-MM-DD_*.cocorarec.gz | ForEach-Object { $_.Name; npm run --silent repetir -- "$($_.FullName)"; "codigo: $LASTEXITCODE" }
```

Vuelve a jugar cada partida en la misma sala, sin red, y compara el estado en cada tick: si coincide, la grabación sirve para reproducir cualquier cosa que haya pasado. Necesita `cargo` (viene con Rust). La primera vez compila.

**Va bien si** cada grabación termina con `codigo: 0`. Con 1, un tick salió distinto o el archivo no se puede leer; con 2, el comando está mal escrito o la grabación es de una versión anterior. Si no da 0, guarda el archivo y copia la línea completa: no repitas la partida para taparlo.

### Los resúmenes de cada jugador

Cada línea `MEDIDA` del registro es **un tramo de una persona**, no una partida: quien recarga a la mitad deja dos. Sale al acabar, al salir y al cerrar la pestaña, si se jugó 60 s o más (con menos, solo si hubo fallas o diferencias).

En los comandos, cambia `AAAA-MM-DD` por la fecha de la sesión, `--desde` por la hora en que empezó la partida 1, `--hasta` por la hora en que acabó la 5 y `--personas` por cuántas personas jugaron. Así quedan fuera las pruebas y la medida de FPS. Si repiten una partida, `--hasta` pasa a ser la hora en que acabó esa. Las horas son del mismo día: jueguen sin pasar de la medianoche.

```powershell
node tools/replay/readReports.mjs logs\errores-AAAA-MM-DD.log --desde 19:00 --hasta 22:00 --personas 7
```

Muestra una tabla con las líneas (un `-` es un dato que no vino), cuántas dejó cada persona en cada modo y en cada mapa, los otros avisos de su navegador (cierres, congelamientos y errores) y los dos resultados. `AVISO: le falta <mapa>` no impide aprobar: anota por qué (murió antes del minuto, no jugó).

**Va bien si** dice `Predicción: PASA` y `Correcciones: PASA`.

Al final sale `Por mapa (medianas)`, con el ping y las correcciones. Copia esas líneas en la tabla de la fase 2.

Busca también errores del servidor en el registro. **Va bien si** no muestra nada:

```powershell
Select-String -Path logs\errores-AAAA-MM-DD.log -Pattern '\] SERVIDOR' -Context 0,3
```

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

Con el servidor sin grabar (corre `Remove-Item Env:COCORA_GRABAR` y arráncalo como en el paso 2) y **solo el portátil conectado**. Ojalá no sea el PC del servidor.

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

Con los resultados, llena la columna «Resultado» de las dos tablas en [MIGRACION_RUST.md](MIGRACION_RUST.md). Sin nombres.

## 7. Las partidas de la fase 3

Las cuatro van con 7 personas o más y bots. Si es otro día, repite antes los pasos 1 y 2.

| Partida | Modo | Mapa | Enlace del grupo A | Enlace del grupo B |
| --- | --- | --- | --- | --- |
| 7 | Battle Royale | Valle del Cocora | `?simwasm&protowasm` | `?simwasm=sombra&protowasm=sombra` |
| 8 | Battle Royale | Gran Malecón del Río | `?simwasm=sombra&protowasm=sombra` | `?simwasm&protowasm` |
| 9 | Equipos, 4 contra 4 | Gran Malecón del Río | `?simwasm&protowasm` | `?simwasm=sombra&protowasm=sombra` |
| 10 | Carrera de armas | Carguero | `?simwasm=sombra&protowasm=sombra` | `?simwasm&protowasm` |

Cada una sigue los pasos del paso 4, con su propio servidor que graba y la línea `[ticks]` copiada al cerrarlo. Además:

- **En la 7 y la 8** pidan a alguien que conduzca con un pasajero, a otro que use un dron, y a uno que cierre la pestaña a la mitad y vuelva a entrar.
- **En la 9,** que alguien caiga abatido y lo levanten.
- **Con teléfonos, si los hay,** en la 7 o la 10. En su enlace agrega `&perf`: cada tres segundos sale en la consola del servidor un renglón `[perf]` con su nombre, sus FPS y su red. Anota si entra, si puede jugar hasta el final y si vuelve solo a la partida después de bloquear la pantalla unos segundos.

**La 10, con el programa de escritorio.** Es el que van a usar después para alojar, y corre el mismo servidor. En vez del comando de siempre:

```powershell
$env:COCORA_GRABAR='1'; npm run servidor
```

En el panel pon el puerto 3000 y el acceso para la red local e Internet, y enciéndelo. La grabación y el registro quedan en `%APPDATA%\Cocora Strike Servidor\` (`recordings` y `logs`), no en la carpeta del juego: usa esas rutas al revisarlas.

**El panel, si se quiere.** Para mirar quién está conectado sin ir a la consola, arranca el servidor con una contraseña que elijas para ese día, y abre `http://127.0.0.1:3000/admin/` con el usuario `admin`:

```powershell
$env:ADMIN_PASSWORD='<la que elijas>'
```

También sirve ponerla en el archivo `.env` de la carpeta del juego: el servidor lo lee.

Al terminar, revisa las grabaciones como en el paso 5. Para los informes corre el comando una vez por partida, con su hora de inicio y de fin, y mira solo `Por mapa` y los avisos de los navegadores (`Correcciones` no va a pasar, porque le faltan los otros mapas):

```powershell
node tools/replay/readReports.mjs logs\errores-AAAA-MM-DD.log --desde 22:15 --hasta 22:35 --personas 7
```

Las líneas de la 7 y la 8 van en la tabla de la fase 3.

## 8. Las partidas de la fase 4

Prueban el canal UDP: el estado del mundo y los pasos de cada jugador viajan sin esperar a que el Wi-Fi reponga lo perdido. Es la misma partida dos veces, con 7 personas o más y bots. Lo que importa es quién juega por Wi-Fi: anótalo.

| Partida | Modo | Mapa | Enlace de todos |
| --- | --- | --- | --- |
| 11 | Battle Royale | Valle del Cocora | `?protowasm` |
| 12 | Battle Royale | Valle del Cocora | `?protowasm&sincanal` |

Las dos con el mismo servidor, que ofrece el canal solo si se le pide:

```powershell
$env:COCORA_CANAL='1'; $env:COCORA_GRABAR='1'; $env:HOST='0.0.0.0'; $env:PORT='3000'; .\rust\target\release\cocora-server.exe
```

- **Va bien si** la consola muestra `canal UDP: abierto en el puerto 3000`.
- **Si dice que no se pudo abrir,** otro programa usa ese puerto UDP. Se juega igual por WebSocket, pero la partida 11 no probaría nada: cambia `PORT`.
- **Si Windows pregunta por la red,** es la misma pregunta del paso 2, y decide quien aloja: el permiso de `cocora-server` vale para TCP y para UDP. Con el UDP cerrado nadie se queda por fuera: a los 4 segundos el navegador deja de insistir y todo sigue por WebSocket.

Antes de la partida 12, detén el servidor y arráncalo otra vez, como en las demás. Al terminar, borra la variable con `Remove-Item Env:COCORA_CANAL`.

Revisa las dos grabaciones como en el paso 5. Luego corre una vez los informes con las horas de las dos partidas:

```powershell
node tools/replay/readReports.mjs logs\errores-AAAA-MM-DD.log --desde 22:40 --hasta 23:20 --personas 7
```

En la tabla, la columna `transporte` dice por dónde terminó cada persona. En `Por mapa` salen dos líneas, `cocora por UDP` y `cocora por WebSocket`: cópialas en la tabla de la fase 4. **Si en la partida 11 alguien sale con `ws`,** a esa persona no le abrió el canal, o su red no daba abasto y el servidor lo dejó: anota si iba por Wi-Fi, por cable o en teléfono. Los `cambios de camino` dicen cuántas veces se cayó y volvió: uno o dos al empezar son normales, porque el navegador deja de contestar mientras arma el mapa.

## Lo que ya se probó y lo que falta

El 22-12-2026 se grabó un servidor real con 7 clientes automáticos (no personas) en 5 mapas, con reconexiones, pasajero, carrusel y bots: 0 diferencias. El 24-12-2026 se ensayó una completa en el Carguero con dos navegadores y cinco jugadores automáticos, con los mismos comandos y enlaces, también por la dirección de la red. El 25-12-2026 se ensayaron las partidas 7 a 10, de minuto y medio, con un navegador y seis jugadores automáticos en el mismo equipo, y la 11 y la 12, de la misma forma. Falta probar con personas de verdad, una sola partida de 15 minutos y el navegador con 7 personas. En la partida 2, pidan a alguien que vaya de **pasajero** en un vehículo y que suba al **carrusel** del Malecón.
