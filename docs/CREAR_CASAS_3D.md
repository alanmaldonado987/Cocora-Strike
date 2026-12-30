# Cómo crear casas 3D modulares y destructibles

Guía de referencia para crear casas 3D divididas por piezas/elementos en **Batalla en el Cocora**, previsualizarlas con el **Visor de Casas 3D** e integrarlas al juego cuando estén listas.

La plantilla de referencia dentro del proyecto es `Modelos 3D/Elementos 3D/Casas 3D/modular-colonial-house-model` (guardada con `NO_INCLUIR` para que no se cargue en el juego hasta que decidas integrarla).

---

## 1. Estructura de carpeta de una casa nueva

Cada casa vive en su propia carpeta dentro de `Modelos 3D/Elementos 3D/Casas 3D/<nombre-de-la-casa>/`:

```text
Modelos 3D/Elementos 3D/Casas 3D/mi-casa-3d/
├── NO_INCLUIR              # (Opcional) Si existe, queda guardada pero NO entra al juego
├── casa.json               # (Opcional) { "clave": "mi_casa", "largo": 14, "ancho": 1.2 }
└── src/
    └── model/
        ├── textures.ts     # Paleta de materiales PBR con texturas pintadas en <canvas>
        └── houseBuilder.ts # Generador procedural por piezas individuales (THREE.Mesh)
```

> **Regla importante:** Para que `npm run casas` y `npm run visor:casas` reconozcan el proyecto automáticamente sin configurar nada extra:
> - La función que crea materiales debe llamarse `createMaterialPalette`, `generateTextures`, `makeMaterialPack` o similar (empezar por `generate`/`create`/`make`/`bake` y contener `Texture`, `Material`, `Pack`, `Library`, `Atlas` o `Palette`).
> - La función que arma la casa debe empezar por `build`, `create` o `make` y contener `casa`, `finca`, `house`, `farm`, `home`, `model`, `hacienda`, `cabin`, `cottage`, `villa`, `hut`, `choza`, `rancho`, etc. (por ejemplo `buildCocoraHouse(palette)`).

---

## 2. Reglas de modelado por piezas (para destrucción y juego)

Para que la destrucción por piezas funcione bien tanto en el visor como en el mapa del juego (`tools/bake_casas_3d.mjs` + `shared/map/destructibleHouses.js`):

1. **Cada elemento es un `THREE.Mesh` independiente:**
   - No unas toda la casa en una sola malla. Divide cimientos, pisos, columnas, vigas, paños de muro, tejado, tejas/caballetes, chimenea, barandas y mobiliario en piezas modulares.
   - Asígna a cada malla un `name` descriptivo y `userData` con su grupo y vida, por ejemplo:
     ```ts
     mesh.name = 'Muro_Sur_Izq_01';
     mesh.userData = {
       grupo: 'muro-sur',
       subtipo: 'muro_estuco',
       destructible: true,
       hp: 100,
     };
     ```
2. **Geometrías cerradas y pivote centrado:**
   - Usa geometrías sólidas cerradas (`BoxGeometry`, `ExtrudeGeometry`, etc.) y centra el pivote local de cada pieza alrededor de su caja (`centerGeometry(geom)`) ubicando luego `mesh.position`. Esto hace que al desprenderse o explotar giren y caigan de forma natural.
3. **UVs proporcionales al mundo (en metros):**
   - Escala las coordenadas UV según las dimensiones reales en metros (p. ej. 1.5 m por repetición) para que las texturas de piedra, ladrillo, madera o baldosa no se vean estiradas.
4. **Escala real en metros (referencia: personaje de 2,0 m / juego 1,8 m):**
   - Base de la casa en `y = 0` y centrada en `XZ`.
   - Altura libre interior: **3,2 m** como mínimo, mejor 3,5 m o abierta hasta las vigas.
   - Puertas: al menos **2,5 m** de alto y **1,4 m – 2,4 m** de ancho para que el personaje y la cámara en tercera persona entren cómodos.
   - Cuartos: al menos **4,5 × 4,5 m** de muro a muro, con **3 × 3 m** sin muebles. Las medidas completas, las reglas de diseño y cómo medir la casa (`node tools/medir_casas.mjs`) están en [CASAS_3D.md](CASAS_3D.md), «Que no se sienta pequeña por dentro».
5. **Presupuesto de triángulos y texturas:**
   - Mantén el modelo por debajo de **40 000 triángulos** (si pasa, `npm run casas` lo simplifica automáticamente).
   - Texturas procedurales en `<canvas>` de `512×512` (máximo `2048×2048`) exportadas como `CanvasTexture` / JPEG.
6. **Espacios mínimos y decoración obligatoria:**
   - Toda casa debe incluir al menos: **Sala** (amoblada), **Cuarto / Alcoba** (con cama y mesita), **Cocina** (fogón/mesón), **Baño** (dentro de la casa o en el patio, con su puerta `door_bano`, sanitario y lavamanos) y **Patio** (con decoración como materas con plantas, tinajas, pileta, lavadero o bancas).
   - **Ventanas:** ajusta cada marco, vidrio (`glass_...`) y contraventana (`shutter_...`) exactamente a las medidas del vano del muro para que no queden huecos.

---

## 3. Convención de nombres para piezas interactivas

El horneador del juego (`tools/bake_casas_3d.mjs`) detecta automáticamente puertas y ventanas por el nombre del `THREE.Mesh` (o del grupo padre):

| Elemento | Nombres reconocidos | Qué hace el juego al hornear |
|---|---|---|
| **Hojas de puerta** | `door_...` o `puerta_...` | Quita la hoja del `.glb`, abre el vano en la colisión y coloca una puerta funcional que se abre con `E` y se derriba a tiros. |
| **Vidrios de ventana** | `glass_...`, `vidrio_...`, `cristal_...` (o material transparente) | Quita el vidrio del `.glb` y coloca un vidrio rompible del juego. |
| **Contraventanas** | `shutter_...`, `postigo_...`, `contraventana_...` | Quita las hojas del `.glb` y coloca contraventanas abatibles con `E` y destructibles a tiros. |

> Si necesitas una casa sin efectos extra en el `.glb` final: las luces, fuego, humo o trozos pre-rotos se eliminan automáticamente al hornear.

---

## 4. Guardar una casa sin cargarla en el juego (`NO_INCLUIR`)

Si quieres guardar una casa en el repositorio para trabajarla o revisarla sin que aparezca todavía en las partidas:

- Crea un archivo vacío llamado `NO_INCLUIR` dentro de la carpeta de la casa (o empieza el nombre de la carpeta por `_`).
- Mientras exista `NO_INCLUIR`, `npm run casas` la ignorará y no generará su `.glb` en `client/assets/models/structures/`.
- **El Visor de Casas 3D sí la muestra**, marcada como **"Solo guardada"**, para que puedas inspeccionarla, probar su destrucción e integrarla cuando quieras.

---

## 5. Usar el Visor de Casas 3D (`npm run visor:casas`)

Para abrir el visor local en tu navegador:

```powershell
npm run visor:casas
```

Por defecto abre en `http://localhost:3333` (puedes cambiar el puerto con `--port 3344`).

### Qué puedes hacer en el visor
1. **Explorar todas las casas:** Lista las casas integradas y las guardadas con `NO_INCLUIR`.
2. **Probar destrucción por piezas:**
   - **Inspeccionar:** Haz clic en cualquier pieza para ver su nombre, grupo, dimensiones y HP.
   - **Disparo:** Daña y desprende piezas individuales con gravedad y rebote.
   - **Bomba:** Detona una explosión radial con onda expansiva que lanza las piezas cercanas.
   - **Explosión (slider):** Separa todas las piezas hacia afuera (`0%–100%`) para revisar vigas, muros interiores y mobiliario.
   - **Personaje 2m:** Muestra una silueta de referencia de 2 metros con regla para validar escala de puertas y cuartos.
3. **Comparar Código vs GLB horneado:** Si la casa ya está integrada, alterna entre `Fuente: Código` (todas las piezas originales) y `Fuente: GLB horneado` (el archivo exacto optimizado que usa el juego).
4. **Configurar e integrar directo:**
   - Edita `casa.json` (`clave`, `largo`, `ancho`) y guárdalo desde el panel derecho.
   - Pulsa **Incluir en el juego / Excluir del juego (`NO_INCLUIR`)**.
   - Pulsa **Integrar (npm run casas)** para ejecutar el horneado completo y actualizar `client/assets/models/structures/<clave>.glb`, `shared/map/casas3d.data.js` y las cajas de colisión.

### Revisar y sacar imágenes sin abrir el visor a mano

- `node tools/revisar_casa.mjs <carpeta>` arma el modelo por código y dice qué mide, cuántas piezas y triángulos tiene, qué puertas y ventanas reconocería el juego y qué regla no cumple (base en y = 0, centrada, puertas de 2,5 m de alto y 1,4 m de ancho, entrada en la fachada +Z, ventanas a 1,0 m del piso). Con `--piezas` lista cada pieza con su caja. Solo para carpetas con `src/model/houseBuilder.ts`.
- `node tools/capturar_casas.mjs <carpeta> [--interior "sala:x,z>tx,tz"]` abre la casa en el visor (tiene que estar abierto) y guarda en `capturas/casas/` el frente, la vista desde la calle, la parte de atrás, la planta sin techo, el corte sin techo y las vistas de interior a la altura de los ojos. Las vistas de interior también se pueden dejar en un `vistas.json` dentro de la carpeta: `{ "interior": { "sala": [x, z, tx, tz] } }`.
- El visor abre directo en una casa con `http://localhost:3333/?casa=<carpeta>`.

---

## 6. Edificios del pueblo de Salento

Las casas y edificios de la calle del pueblo comparten estilo y medidas, para que se vean del mismo pueblo y encajen en los lotes (`shared/map/salentoTown.js`). Además de las reglas de las secciones 2 y 3:

- **Frente a +Z.** La fachada con la entrada mira a +Z, que es donde queda la calle. Lote de 11 a 16 m de ancho (x) y hasta 18 m de fondo (z) contando andén y patio.
- **Andén de adoquín de arcilla.** Una losa al frente, a todo lo ancho de la fachada, de 2,0 m de fondo y con la cara de arriba a y = 0,18, en adoquín de 20 × 10 cm color ladrillo con junta de arena (espina de pescado, trabado o canasta) y una hilada de remate hacia la calle (`Anden_Sardinel`). Piezas `Anden_…`. Con todos los andenes a la misma altura y del mismo fondo, la calle queda con un andén corrido. El damero rojo y crema se probó y no gustó. Las fincas que comparten la calle no traen andén en el modelo: el juego les pone una losa igual (`client/js/world/townSidewalks.js`, que repite `paintHerringbone` y `paintBrickCourse`), así que un cambio de tono, junta o medida del adoquín se hace en los dos sitios.
- **Fachada.** Muro de cal blanca, zócalo pintado de unos 0,9 m (el color cambia por edificio), teja de barro a dos aguas con la cumbrera paralela a la calle y carpintería de madera con reja de barrotes (verde, azul, ocre o madera rojiza).
- **Piso a y = 0,28.** La base de todas las hojas de puerta va ahí; el andén queda un escalón más abajo.
- **Por dentro.** Pisos de baldosa de 20 × 20 cm como los de los pueblos: ajedrez blanco y negro (recto o en diagonal) o un solo color (blanca, gris cemento o tablón rojo de 25 cm). Sin dameros de otros colores. Una casa lleva sala, alcoba, cocina, baño y patio; la terraza es opcional (techo plano transitable con antepecho de 1,0 m y escalera exterior de peldaños de 0,20 m).
- **Ventana sin vidrio.** Para una ventana que es solo el hueco (las de una escuela de pueblo), pon en el vano una caja invisible (`mesh.visible = false`) del tamaño exacto del hueco y del grueso del muro llamada `vano_<nombre>`, sin `glass_…` ni `shutter_…`. El juego le pone el alféizar para saltarla.
- **Edificios hechos así** (carpetas `pueblo-…`, ya en el juego): casa con terraza, centro médico, escuela y bar. Para pedir otro a un modelo de IA, dale esta sección, las secciones 1 a 3, la sección «Que no se sienta pequeña por dentro» de `docs/CASAS_3D.md` y, como plantilla de código, `casa-pueblo-colombiano/src/model/houseBuilder.ts` y `textures.ts`; dile el programa (qué cuartos y qué muebles), el color de la carpintería y el ancho del lote, y pídele que corra `node tools/revisar_casa.mjs <carpeta>` hasta que no avise nada.
