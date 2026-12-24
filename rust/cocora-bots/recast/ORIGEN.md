# Recast & Detour

Copia sin cambios de `Recast/`, `Detour/`, `DetourCrowd/` y `RecastDemo/ChunkyTriMesh.*` de
[isaac-mason/recastnavigation](https://github.com/isaac-mason/recastnavigation), commit
`599fd0f023181c0a484df2a18cf1d75a3553852e`: el que trae dentro `@recast-navigation/wasm` 0.44.0, el paquete del juego.
Licencia zlib (`License.txt`).

Si se actualiza `@recast-navigation/*` en `package.json`, hay que traer el commit de esa versión (el submódulo
`packages/recast-navigation-wasm/recastnavigation` de `recast-navigation-js`) y volver a comparar.
