# Recast & Detour

Copia sin cambios de `Recast/`, `Detour/`, `DetourCrowd/` y `RecastDemo/ChunkyTriMesh.*` de
[isaac-mason/recastnavigation](https://github.com/isaac-mason/recastnavigation), commit
`599fd0f023181c0a484df2a18cf1d75a3553852e`: el que traía dentro `@recast-navigation/wasm` 0.44.0, el paquete que usaba el servidor de Node.
Licencia zlib (`License.txt`).

El juego ya no usa el paquete de npm. Si se trae otro commit, `cargo test -p cocora-bots -p cocora-recast-paridad` dice si la
malla, las rutas o la multitud cambian.
