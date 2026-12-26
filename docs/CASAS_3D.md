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
- **Cuartos más anchos:** `casa.json` con `{ "ancho": 1.3 }` agranda la casa solo en horizontal (x y z) y deja la altura como está: cuartos 30 % más anchos con el mismo techo, puertas y ventanas a su altura. Va después de ajustar la puerta a 2,5 m. Las puertas dobles (dos hojas juntas) pueden pasar de 2 m: `rust/cocora-sala/src/puertas.rs` las derriba con la jamba de su lado.
- **Tamaño de modelos sin escala:** en metros (una puerta mide unos 2,4 m). Si el modelo viene a tamaño 1, como los de Meshy, se lleva solo a
  12 m de largo; para otra medida pon en la carpeta un `casa.json` con `{ "largo": 10 }`.
- **Sin efectos:** las luces, el fuego, el humo y los trozos pre-rotos se quitan solos.
- **Vanos de puerta:** el comando abre el vano de cada puerta en la colisión, así que se puede entrar aunque el marco
  sea angosto.
- **Materiales:** las piezas que comparten textura y solo cambian de tono se juntan en un material (el tono pasa a color
  por vértice). Se ven igual y el juego las dibuja mucho más rápido.
- **Peso:** más de 40 000 triángulos se simplifica solo. Modelos de muchos MB (texturas de 4K) pueden no abrir:
  expórtalos con texturas de 2K como máximo.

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
colisión, su piso y su malla de las balas, y quien esté encima cae al río (`rust/cocora-sala/src/puentes.rs`).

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
