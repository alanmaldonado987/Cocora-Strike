---
name: cocora-assets-3d
description: Modelos 3D, texturas y animaciones de CocoraStrike, con su ambientación de época (conflicto colombiano de los años 70 a 90). Úsala al agregar, elegir, generar u optimizar un modelo, arma, vehículo, personaje, uniforme o animación, o al colocar objetos en un mapa.
---

# Assets 3D de CocoraStrike

## Ambientación

El juego se inspira en los años más duros del conflicto armado colombiano (décadas de 1970, 1980 y 1990). Uniformes, armas y vehículos del ejército y de la guerrilla deben ser de esa época.

- **Sí:** camuflado M81 woodland y verde oliva, casco M1, correaje ALICE o M1956, botas de caucho en la guerrilla; Galil, G3, FAL, AK-47, M16A1, Uzi; UH-1H Huey, C-130, M113, Urutu, Cascavel, camionetas Toyota, botes de río.
- **No:** chalecos porta-placas, M4, MP9, AH-64 ni equipo moderno.
- Si ves un asset que no es de la época, avísalo; no lo reuses sin decirlo.

## Modelos reales, no figuras de relleno

Lo que se coloca en el mundo (edificios, vegetación, puentes, botín, fauna, vehículos) usa su modelo `.glb` real de `client/assets/models/<categoría>/`. Las primitivas (cubos, cápsulas) solo sirven de respaldo si el modelo no carga, y no como diseño final.

## Flujo para un modelo nuevo

1. **Origen.** Modelos generados con Meshy (cuenta Pro del proyecto) o con licencia clara. Anota autor y licencia en `client/assets/models/CREDITOS.md` **antes** de subirlo. Lo que no tiene permiso confirmado no va a GitHub.
2. **Fuentes.** Los archivos crudos van en `Modelos 3D/`, que **no va a git**. A `client/assets/models/` solo llega el modelo procesado.
3. **Optimización.** Usa las herramientas de `tools/` (`@gltf-transform`, `meshoptimizer` y `sharp`): malla comprimida, texturas reducidas y sin nodos sobrantes. Hay ejemplos en `tools/bake_*.mjs` y `tools/build_*.mjs`. Revisa el peso y los draw calls con `npm run perf:drawcalls`.
4. **Colisión.** La colisión no sale del GLB durante la partida: se hornea con su herramienta a un `*.data.js` (tabla de `CLAUDE.md`, por ejemplo `npm run casas`, `npm run barco` o `npm run contenedores`). Un objeto que se ve sin colisión o que choca sin verse es un error: cambia el dibujo y el choque a la vez.
5. **Dibujo.** Lo repetido va con `InstancedMesh` y entra en el recorte (`maleconCulling.js`, `instanceCulling.js`). Los personajes y objetos lejanos usan nivel de detalle (`*Lod.js`).
6. **Animaciones.** Los clips y su retarget están en `client/js/player/`. `soldierAvatar.js` lo usan los 20 personajes, el nado, la cobertura y los vehículos: corre `soldierClips`, `parkourClips` y `swimAnim`. Detalle en `docs/ANIMACIONES_*.md`.

## Problemas conocidos

- **Normales con NaN en mallas de Meshy:** el bloom las convierte en «bolas luminosas». Limpia las normales al importar.
- **Superficies planas a menos de ~4 cm una de otra** parpadean de lejos. Sepáralas o usa `polygonOffset`.
- **Texturas en `canvas`:** no desenfoques punto por punto (llevó la carga del mapa a más de 50 s).
- **Verifica de cerca** y con el encuadre del reporte: un modelo visto en silueta desde lejos no está verificado (skill `cocora-pruebas`).
