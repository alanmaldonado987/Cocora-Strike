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
   - Altura libre interior: ~3,0 m a 3,4 m.
   - Puertas: al menos **2,5 m** de alto y **1,2 m – 2,4 m** de ancho para que el personaje y la cámara en tercera persona entren cómodos.
5. **Presupuesto de triángulos y texturas:**
   - Mantén el modelo por debajo de **40 000 triángulos** (si pasa, `npm run casas` lo simplifica automáticamente).
   - Texturas procedurales en `<canvas>` de `512×512` (máximo `2048×2048`) exportadas como `CanvasTexture` / JPEG.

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
