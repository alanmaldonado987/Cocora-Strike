# Texturas PBR del terreno (piloto `?pbr`)

Sets CC0 de [ambientCG](https://ambientcg.com) (descarga `https://ambientcg.com/get?file=<Id>_1K-JPG.zip`),
procesados con `python -P tools/build_terrain_pbr.py <carpeta>`. Licencia CC0: uso libre, también comercial, sin
atribución obligatoria.

Por capa: `<capa>_albedo.jpg` (color, 1024 px), `<capa>_normal.jpg` (normal OpenGL, 1024 px) y `<capa>_orm.jpg`
(R = oclusión, G = rugosidad, 512 px). Las usa `client/js/world/terrainPbr.js` solo con `?pbr` en la URL.

| Capa | Set de ambientCG | Uso |
|---|---|---|
| cobble | PavingStones150 | calles empedradas del pueblo |
| trail | Ground068 | senderos |
| sand | Ground080 | arena de la ribera |
| riverbed | Gravel041 | lecho del río |
| rock | Rock058 | acantilados, ruinas y cuevas |
| soil | Ground048 | terrazas cafeteras y aserradero |
| grass | Grass004 | detalle del pasto |
