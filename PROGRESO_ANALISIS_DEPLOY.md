# Progreso del análisis de despliegue (solo análisis, sin tocar código)

- [x] 1. Auditoría del repo y peso de activos. Revisado: `package.json`, `server/index.js`, `server/staticFiles.js`, `server/buildId.js`, `client/index.html`, `client/js/net/*`, `client/js/main.js`, `client/js/core/assetUrl.js`, `shared/physics/rapierWorld.js`. Hallazgos: sin dependencias nativas obligatorias (Rapier y Recast son WASM); `client/` pesa 171 MB (GLB 125 MB); `bollo_yuca.glb` 39,2 MB huérfano; `stone_bridge.glb` solo 0,16 MB; el cliente usa rutas del mismo origen (`io()`, `/api/*`, `/socket.io/socket.io.js`, `/vendor`, `/shared`); el servidor necesita `client/assets/models/structures/*.glb`.
- [x] 2. Perfil de carga del servidor. Medido: reposo ~283 MB, partida ~430–470 MB, pico 580–675 MB al armar la malla de bots; tick p50 ~2 ms de 50 ms; sin CPU en reposo.
- [x] 3. Comparativa de hosting gratuito. Cloudflare Pages (25 MiB/archivo) para el cliente; Render 512 MB no alcanza; Fly.io sin plan gratis; Oracle recortado (verificar); HF Spaces dudoso.
- [x] 4. Plan de despliegue y entrega: `ANALISIS_DESPLIEGUE_SERVIDOR.md`.
