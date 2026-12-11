# Postproceso con pmndrs/postprocessing (brillo)

**Fecha:** 2026-12-11 · **Estado:** implementado en `dev-dairo` (sin comitear)

## Por qué
El fuego, las explosiones de three.quarks, los fogonazos y las luces se veían planos. Un brillo (bloom) suave en lo
que de verdad brilla les da presencia sin tocar el resto de la escena.

## Qué se hizo
- Dependencia `postprocessing` ^6.39.6 (compatible con three 0.187; peer `<0.188`). Servida en
  `/vendor/postprocessing` (server/index.js) y en el import map de `client/index.html`.
- `client/js/core/postFx.js`:
  - `postFxEnabled(presetId, bloomSetting)`: solo calidad **media** y **alta**, y si el ajuste está encendido.
  - `createPostFx(renderer)`: `EffectComposer` (búferes HalfFloat, sin profundidad) con `SourcePass` (copia la
    textura de la escena del reescalado) + `EffectPass(BloomEffect, RcasEffect)` a pantalla.
  - Bloom: `mipmapBlur`, umbral de luminancia lineal 0,6 con transición de 0,25, intensidad 1,1, radio 0,7.
  - `RcasEffect`: la misma nitidez RCAS (FSR 1) que hacía el reescalado, como efecto de pmndrs (CONVOLUTION).
- `SceneUpscaler.setPostFx(postFx|null)` (core/upscaler.js): con postproceso la escena siempre va a la textura
  (también a escala 1) y el compositor reemplaza el pase de reescalado.
- Ajuste `bloom` (por defecto encendido) en core/settings.js, casilla «Brillo en fuego, explosiones y luces» en
  Ajustes › Gráficos. main.js lo aplica en caliente al cambiar ajustes o calidad.
- El arma en primera persona y el HUD se dibujan después: no llevan brillo.

## Fuera de alcance
- WebGPU (el postproceso solo existe con WebGLRenderer).
- Calidades mínima y baja (coste en GPUs débiles).
- Corrección de color y viñeta: posibles en el mismo `EffectPass` más adelante.

## Verificación
- `test/postFx.test.js` (presets y ajuste guardado).
- Capturas: en el menú de día no cambia ningún píxel de cielo, nubes ni pasto; en un arnés, un punto blanco y una
  esfera amarilla brillante reciben halo y un cubo gris no.
- Nota: la textura de la escena es UnsignedByte (sRGB), así que los valores HDR > 1 se recortan antes del brillo.
