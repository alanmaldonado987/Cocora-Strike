# Agregar casas al juego

Las casas del mapa salen de la carpeta `Modelos 3D/Elementos 3D/Casas 3D`. Todas son destructibles: los disparos y
las explosiones las rompen por partes y lo que queda sin apoyo se cae.

> Para ver la guía completa de **cómo crear casas nuevas desde cero** y usar el **Visor de Casas 3D** (`npm run visor:casas`), consulta [CREAR_CASAS_3D.md](CREAR_CASAS_3D.md).

## Pasos

1. Copia la casa en su propia carpeta dentro de `Modelos 3D/Elementos 3D/Casas 3D`.
2. Corre:

   ```powershell
   npm run casas
   ```

3. Reinicia el servidor del juego. La casa nueva ya aparece en el mapa, con puertas y botín.

Para ver qué detecta sin cambiar nada: `npm run casas:ver`.

## Qué puede ir en la carpeta

- **Un proyecto que arma la casa con código** (TypeScript o JavaScript con Three.js, como los tres de ahora). El
  comando busca solo una función exportada cuyo nombre empiece por `build` y diga qué es (`buildFincaModel`,
  `buildColombianFinca`, `buildCasa`…). Si esa función necesita texturas o materiales, usa la función del proyecto
  que los crea (`generate…`, `create…`, `make…` o `bake…` con `Texture`, `Material`, `Pack` o `Library` en el nombre).
- **Un componente de React Three Fiber** que dibuje la casa (por ejemplo `<Finca />` o `<Casa />`, también con
  `export default`). Se dibuja una vez con un React mínimo propio, sin instalar nada; si usa `zustand` u otras librerías
  para su interfaz, se reemplazan solas.
- **Un archivo `.glb`** (por ejemplo, exportado de Meshy, Blender o Sketchfab).

El nombre de la función o del componente tiene que decir qué es: `casa`, `finca`, `house`, `farm`, `hut`, `choza`,
`cabin`, `rancho`, `hacienda`, `villa`…

## Para que salga bien

- **Puertas:** nombra cada hoja de puerta `door_…` o `puerta_…`. Se quitan del modelo y el juego pone ahí puertas que
  se abren con E y se derriban a tiros. Sin puertas, la casa queda cerrada (el comando lo avisa).
- **Ventanas:** los vidrios (`glass`/`vidrio`/`cristal` en el nombre o material transparente) y las contraventanas
  (`shutter`/`postigo`/`contraventana`) se quitan del modelo. En cada vano, el juego pone un vidrio que se rompe solo y,
  si la ventana tenía contraventanas, dos hojas que se abren con E y se rompen a tiros.
- **Tamaño:** se agranda sola hasta que su puerta mida al menos 2,5 m (el personaje mide 1,8 m).
- **Cuartos más anchos:** `casa.json` con `{ "ancho": 1.3 }` agranda la casa solo en horizontal (x y z) y deja la altura como está: cuartos 30 % más anchos con el mismo techo, puertas y ventanas a su altura. Va después de ajustar la puerta a 2,5 m. Las puertas dobles (dos hojas juntas) pueden pasar de 2 m: `server/room/interactables.js` las derriba con la jamba de su lado.
- **Techos y altillo más altos:** `casa.json` con `{ "alto": 1.19 }` hace lo mismo que `ancho` pero hacia arriba: techos,
  puertas, ventanas y altillo suben un 19 % con la misma planta. Dos cuidados: el piso no puede cruzar un nivel de la
  rejilla de colisión (cada 15 cm), porque el personaje quedaría flotando sobre él, y las escaleras quedan más
  empinadas. Después de cambiarlo mide la casa y su altillo (`node tools/medir_casas.mjs --id … --piso 4.2 --plano`).
- **Tamaño de modelos sin escala:** en metros (una puerta mide unos 2,4 m). Si el modelo viene a tamaño 1, como los de Meshy, se lleva solo a
  12 m de largo; para otra medida pon en la carpeta un `casa.json` con `{ "largo": 10 }`.
- **Sin efectos:** las luces, el fuego, el humo y los trozos pre-rotos se quitan solos.
- **Vanos de puerta:** el comando abre el vano de cada puerta en la colisión, así que se puede entrar aunque el marco
  sea angosto.
- **Muros de bloques o tablas sueltos:** si el muro está hecho de cajas separadas unos centímetros (para verlas caer
  una a una), por las rendijas se ve el otro lado. El comando las cierra solo: dos cajas del mismo material a menos de
  5 cm quedan a ras. Para otro tope, `casa.json` con `{ "juntas": 0.08 }` (metros; `0` las deja como vienen). Solo
  une cajas sin girar; un panel de techo inclinado conserva su rendija.
- **Muro corrido:** si cada bloque trae la textura entera, el muro se ve como una cuadrícula de baldosas.
  `casa.json` con `{ "muroContinuo": 2 }` hace que la textura corra por todo el muro y se repita cada 2 m (en espejo,
  así no se le notan los bordes). Sirve para revoque o cal; un muro de piedra o de tablas se ve mejor bloque a bloque.
- **Materiales:** las piezas que comparten textura y solo cambian de tono se juntan en un material (el tono pasa a color
  por vértice). Se ven igual y el juego las dibuja mucho más rápido.
- **Peso:** más de 40 000 triángulos se simplifica solo. Modelos de muchos MB (texturas de 4K) pueden no abrir:
  expórtalos con texturas de 2K como máximo.

## Que no se sienta pequeña por dentro

Una casa hecha a escala real queda apretada en el juego, por tres razones que se pueden medir:

- La cámara de tercera persona va 1,85 m detrás del personaje y 0,4 m al lado cuando está bajo techo. En un cuarto
  de menos de 4 m choca con la pared y se pega a la espalda.
- El personaje corre a 5,5 m/s: cruza un cuarto de 4 m en menos de un segundo.
- El personaje mide 1,80 m de alto y 0,76 m de ancho, con los ojos a 1,64 m.

Por eso una casa nueva se dibuja entre 1,3 y 1,5 veces más grande que una de verdad, con estas medidas:

| Parte | Mínimo | Mejor |
|---|---|---|
| Cuarto, de muro a muro | 4,5 × 4,5 m | 5 × 6 m |
| Espacio sin muebles dentro del cuarto | 3 × 3 m | 4 × 4 m |
| Techo (del piso a la viga más baja) | 3,2 m | 3,5 m, o abierto hasta las vigas |
| Puerta de una hoja, ancho | 1,4 m | 1,6 m |
| Pasillo y corredor con baranda, ancho libre | 2,5 m | 3 m |
| Borde bajo de la ventana sobre el piso | 0,9 a 1,1 m | igual |

La puerta se lleva sola a 2,5 m de alto. Con el techo a menos de 3,2 m el dintel casi lo toca y el cuarto se ve
aplastado.

Al diseñarla:

1. **Menos cuartos y más grandes.** Dos o tres por casa en vez de seis pequeños, cada uno con dos salidas.
2. **Techo alto o sin cielo raso,** con las vigas a la vista. Es lo que más espacio da en tercera persona.
3. **Puertas y ventanas alineadas,** para que al entrar se vea el paisaje del otro lado.
4. **Muebles a tamaño real, bajos y contra la pared.** Si se agrandan con la casa, el cuarto vuelve a verse pequeño.
   Una mesa en el centro parte el espacio libre en dos: déjala a un lado.
5. **Paredes claras y piso más oscuro.** Un interior oscuro se ve más pequeño.
6. **Corredor ancho alrededor.** Hace de paso entre el campo abierto y el interior, y la entrada no es un embudo.

Para arreglar una casa que ya está hecha sin volver a modelarla: `casa.json` con `{ "ancho": 1.3 }` ensancha cuartos
y puertas un 30 %. No sube el techo: eso se cambia en el modelo.

El `ancho` tiene un tope: **la puerta más ancha no puede pasar de 2,5 m.** Una puerta doble es en el juego una sola
hoja estirada al ancho del vano, y el dibujo, el derribo con su jamba y `test/fincasDestructibles.test.js` cuentan con
ese límite. Por eso la `finca_modular_v2` quedó en 1.38 y la v1 en 1.49. Los muebles también se estiran con la casa.
Después de cambiar el `ancho` corre `npm run casas`, `node tools/medir_casas.mjs` y las pruebas `paracaidasCasas`,
`fincasDestructibles` y `mapFingerprint` (la huella del mapa cambia: `UPDATE_MAP_GOLDEN=1`).

### Medir una casa

Después de `npm run casas`, mide cómo quedó por dentro con la colisión que usa el juego:

```powershell
node tools/medir_casas.mjs
```

Para una sola casa con su plano en texto: `node tools/medir_casas.mjs --id finca_modular_v2 --plano`. Cada casa sale
con sus cuartos (de muro a muro, espacio sin muebles y altura del techo), sus corredores, puertas y ventanas, y una
línea `QUEDA CORTA` con lo que no llega al mínimo. Los mínimos están en `MINIMOS`, al comienzo de la herramienta. La
altura del techo tiene un margen de 15 cm y las medidas en planta, de 12 cm.

Un altillo o segundo piso se mide con `--piso` y su altura sobre la base de la casa, por ejemplo
`node tools/medir_casas.mjs --id finca_modular_v2 --piso 4.2 --plano`. Solo cuenta donde hay 1,8 m libres, así que
el área que sale es la que se camina de pie. Para que un altillo sirva: nada entre 40 cm y 1,8 m sobre su piso que
cruce el paso (tirantes, vigas de amarre, topes de muro), pasos de 1,5 m o más entre barandas y los muebles bajo el
alero. Subir la casa con `alto` no quita una viga del paso: sube con ella.

Las rendijas de los muros las cuenta `wallSlits` (misma herramienta) sobre el `.glb` horneado, y
`test/medirCasas.test.js` falla si una casa de bloques vuelve a tenerlas.

Cómo quedaron las cinco casas el 25 de diciembre de 2026, después de ensanchar las dos modulares (estaban en 1.3, como la choza y `finca_destructible`):

| Casa | Cuarto principal (muro a muro / sin muebles) | Techo | Puertas | Qué queda corto |
|---|---|---|---|---|
| `finca_destructible` | 5,8 × 7,8 m / 5,0 × 5,0 m | 4,8 m | 1,81 m | Corredores de 2,3 m de ancho |
| `choza_destructible` | 5,8 × 6,5 m / 4,3 × 4,8 m | 4,5 m | 1,62 m | Ventanas a 1,59 m del piso |
| `finca_destructible_v2` | 6,3 × 6,3 m / 6,0 × 6,0 m | 3,0 m | 1,86 m | Techo bajo |
| `finca_modular_v1` (`ancho` 1.49, `alto` 1.14) | 5,5 × 6,8 m / 3,5 × 3,8 m | 5,2 m (3,0 m en un cuarto) | 2,48 m y dos de 1,40 m, de 2,85 m de alto | Cuartos laterales de 3,3 a 3,5 m de ancho; ventanas a 1,19 m; el altillo sigue bajo |
| `finca_modular_v2` (`ancho` 1.38, `alto` 1.19) | 4,5 × 6,3 m / 4,5 × 4,8 m | 3,0 m | 2,48 m, una de 1,45 m y tres de 1,37 m, de 2,97 m de alto | Los cuartos pequeños y tres puertas por 3 cm |

## Otras opciones

- Para que una carpeta no entre al juego: ponle un nombre que empiece por `_` o deja dentro un archivo `NO_INCLUIR`.
- Para darle otro nombre en el juego: `casa.json` con `{ "clave": "mi_casa" }`.
- Si borras una carpeta y corres `npm run casas`, esa casa sale del juego.

Los archivos que se generan: `client/assets/models/structures/<clave>.glb`, `shared/map/casas3d.data.js` y las cajas de
colisión en `shared/map/eraCollisionProxy.data.js`. No se editan a mano.

## Puentes

Los puentes funcionan igual, con su propia carpeta y su propio comando:

1. Copia el puente en su propia carpeta dentro de `Modelos 3D/Elementos 3D/Puentes` (proyecto con código Three.js, un
   componente de React Three Fiber como `<Bridge />`, o un `.glb`). La función o el componente debe tener `bridge` o
   `puente` en el nombre.
2. Corre:

   ```powershell
   npm run puentes
   ```

3. Reinicia el servidor.

El comando deja el largo del puente a lo largo del río y mide su tablero. También quita las piezas que tapen el
paso (algo que cruce el camino entre la rodilla y la cabeza). Los puentes se reparten en los cruces de
`BRIDGE_CROSSINGS` (`shared/map/bridges.js`). Cada cruce tiene un modo:

- `terraplen`: desde cada orilla se levanta tierra hasta el nivel del tablero.
- `angosto`: el río se estrecha en ese tramo para que el puente calce.

En los dos modos, la tierra donde empieza el tablero queda a su misma altura. Opciones en `puente.json`, igual que
`casa.json`.

Cada puente se ensancha solo hasta dejar 4 m libres entre barandas, para que pase un carro. Para otro ancho, pon
`{ "paso": 5 }` en su `puente.json` (`0` lo deja como venga). Los peldaños de la entrada quedan bajo tierra.

Los puentes se destruyen con explosivos: cada uno se divide en 4 tramos a lo largo (`BRIDGE_SECTIONS`) con 320 de vida
(`BRIDGE_SECTION_HP`), unos 3 cohetes o granadas; la BT-500 del Halcón tumba el puente entero. Un tramo caído pierde su
colisión, su piso y su malla de las balas, y quien esté encima cae al río (`server/room/bridges.js`).

## Decorado de eventos (árbol de Navidad)

El árbol de Navidad gigante de la plaza de Salento es el `.glb` de `Modelos 3D/Elementos 3D/Evento Navidad/Arbol`:

```powershell
npm run eventos
```

Se hornea a `client/assets/models/structures/arbol_navidad.glb` y `shared/map/eventos3d.data.js` (`ground`: la altura
del piso del modelo, porque su follaje baja más). El alto final (100 m, del piso a la punta) está en `EVENT_HEIGHTS`
(`shared/map/eraStructures.js`). Su colisión sale solo de algunas piezas, por nombre (`ERA_PROXY_PARTS`):

- `Escalera_raiz_*`: cada peldaño es una caja con baranda por fuera; los que falten en el modelo se rellenan.
- Plataformas y barandales de la copa: cajas.
- `Nucleo_Follaje_*` y el tronco: cilindros por dentro, sin tapar las escaleras.
- `Raices`: donde bajan cerca del piso, el mapa levanta la tierra para que salgan de ella.

Si el árbol nuevo trae otros nombres, ajusta `ERA_PROXY_PARTS` y corre `npm run build:collision`. Al acercarse suenan
villancicos de dominio público sintetizados en el juego (`client/js/audio/christmasMusic.js`).

## Regalos (botín)

Todo el botín del mapa va dentro de regalos que se abren con E. Los modelos están en
`Modelos 3D/Elementos 3D/Evento Navidad/Regalos`, dos archivos por regalo: `Regalo_NN_…_ensamblado_….glb` (cerrado) y
`Regalo_NN_…_en_planta_….glb` (las piezas desarmadas en el piso: el regalo ya abierto). Tras cambiarlos:

```powershell
npm run regalos
```

Se simplifican y se guardan en `client/assets/models/loot/regalo_N.glb` y `regalo_N_abierto.glb`, con sus medidas en
`shared/regalos.data.js`.
