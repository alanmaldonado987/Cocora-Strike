# Análisis de despliegue: frontend en CDN + servidor en hosting gratuito

Fecha: 2026-12-19. Solo análisis: no se modificó código ni configuración. Las cifras de RAM y CPU son **medidas en este equipo** (Node 24, Windows) con la sala real y bots; las de los hosting salen de búsquedas web de hoy y las dudosas están marcadas **(sin verificar)**.

## 0. Resumen

- El juego **no está listo para separarse sin tocar código**. Hoy el servidor Express entrega todo: la página, `/shared`, las librerías de `node_modules` bajo `/vendor/*`, `/socket.io/socket.io.js` y los assets, y el cliente se conecta con `io()` al mismo origen. Faltan ~5 cambios pequeños (sección 5).
- El servidor **necesita ~450–470 MB de RAM estable y ~625–675 MB de pico** al armar la malla de navegación de los bots. Un host de 512 MB no sirve; 1 GB es justo; 2 GB o más es cómodo.
- El servidor **también necesita parte de los assets**: Rapier carga `client/assets/models/structures/*.glb` para las colisiones. No se puede desplegar sin ellos.
- Archivo huérfano pesado confirmado: `bollo_yuca.glb` (39,2 MB, ningún código lo nombra). `stone_bridge.glb` pesa solo 0,16 MB; no es problema.
- Recomendación: **Cloudflare Pages** para el cliente y, para probar con amigos, **tu propio PC + Cloudflare Tunnel** (gratis, con `wss`). Para algo permanente y gratis, **Oracle Always Free**, con la reserva de que Oracle recortó el plan (sección 3).

## 1. Auditoría del repositorio

### Stack
- Node `>=18.14` (`package.json`); probado con Node 24.16. ES modules.
- Servidor: `express` 4, `socket.io` 4.8 (WebSocket con sondeo de respaldo), `@dimforge/rapier3d-deterministic-compat` 0.21 (WASM incrustado), `@recast-navigation/core` y `generators` 0.44 (WASM, corre en un worker: `server/nav/navWorker.js`).
- **Dependencias nativas:** ninguna obligatoria. Rapier y Recast son WASM, así que ARM y x64 dan igual. Solo `bufferutil` es opcional (nativo, mejora WebSocket; si falla la instalación, no pasa nada).
- `three`, `postprocessing`, `three-mesh-bvh`, `three.quarks`, `animouse` son del cliente, pero el servidor Express las sirve desde `node_modules` (`/vendor/*`). `electron`, `electron-builder`, `sharp`, `playwright`, `typescript` son `devDependencies`: instalar con `npm ci --omit=dev`.
- `server/index.js` lee un `.env` en la raíz (`process.loadEnvFile`). Variables que ya existen: `PORT`, `HOST`, `PUBLIC_URL`, `TRUST_PROXY`, `MAX_PLAYERS` (24 por defecto), `NAV`, `PHYSICS`, `ERROR_LOG_DIR`, `LOG_CONNECTIONS`, `ADMIN_PASSWORD` y afines.

### Peso de `client/` (171 MB en disco; 639 archivos)
| Tipo | Archivos | Peso |
|---|---|---|
| `.glb` | 230 | 125,3 MB |
| `.jpg` | 72 | 13,8 MB |
| `.png` | 14 | 0,7 MB |
| audio (`.wav` 56, `.ogg` 1, `.mp3` 1, flac, otros) | ~60 | ~8 MB |
| texturas de terreno `.bc.gz` (3) | 3 | 7,6 MB |

Mayores: `characters/bollo_yuca.glb` 39,2 MB; `structures/arbol_navidad.glb` 4,3; `terrain_albedo.bc.gz` 3,7; los GLB del Malecón 2,3–2,7 cada uno; `epic_boss_battle.ogg` 2,4.

### Huérfanos y qué excluir
- **`models/characters/bollo_yuca.glb` (39,2 MB):** sin referencias en `client/js`, `shared`, `server`, `tools` (salvo la mención en la herramienta de importación). Es lo único por encima de los 25 MiB de Cloudflare Pages. **Excluirlo.** (No confundir con `character_bollo.glb` y `fp/outfit/bollo.jpg`, que sí se usan.)
- Un barrido por nombre marcó ~72 MB como "huérfanos", pero casi todo es falso positivo: las texturas `terrain_pbr/*.bc.gz` se piden con nombre armado (`terrain_${kind}.bc.gz`) y los sonidos salen de `sounds/manifest.json`. No borrar nada más sin una revisión manual.
- **`Modelos 3D/` (4 GB en disco):** solo 7 archivos `.js` y `helvetiker_bold.typeface.json` se piden en tiempo de ejecución (`cocoraModels.js`, `armasV1.js`, `avionesShared.js`, `ah6LittleBird.js`, `ah64Wreck.js`, `ch47Transport.js`, `ac130Transport.js`). El resto (`Elementos 3D` 1,7 GB, `CocoraStrike (daycoder)` 1,6 GB, `Sonidos (descargas)` 0,7 GB) es material fuente y **no debe subirse**.
- No subir: `dist/`, `desktop/`, `meshy_output/`, `descarga_mensual/`, `Mapas/`, `docs/`, `test/`, `tools/`, `logs/`, `assets/` de la raíz, `.agent/`, `.claude/`.

### Rutas fijas al mismo origen (lo que impide separar hoy)
| Dónde | Qué hace | Qué pasa en otro dominio |
|---|---|---|
| `client/index.html:651` | `<script src="/socket.io/socket.io.js">` | 404 en el CDN: no hay cliente de Socket.IO |
| `client/js/net/network.js:75` | `window.io(initialSocketOptions())`, sin URL | Intenta conectar al CDN |
| `client/js/main.js:255` | `fetch('/api/next-seed')` | Falla y **cae en silencio a `DEFAULT_MAP_SEED`**: mapa distinto al del servidor (riesgo de desincronización) |
| `client/js/core/errorLog.js:11` | `POST /api/client-error` | Falla; los errores no llegan al servidor |
| `client/index.html` (importmap) | `/vendor/three/…`, `/vendor/rapier/…` | Hay que copiar esas librerías al CDN |
| `import … from '/shared/…'` (16 módulos del cliente) | Importa `shared/` por ruta absoluta | Hay que copiar `shared/` al CDN |
| `server/staticFiles.js:184` (`buildPage`) | Reescribe `index.html` al vuelo con `window.__assetBase='/v/<versión>'` y precarga de módulos | La página estática debe generarse con el mismo esquema (ver sección 5) |
| `client/js/ui/settingsMenu.js:73` | Muestra `location.host` como "Servidor" | Solo cosmético: mostraría el CDN |

Lo que **ya está bien**: `io(..., cors: { origin: '*' })` (Socket.IO acepta otros orígenes), `TRUST_PROXY`, `PUBLIC_URL`, `HOST`, y que `assetUrl()` ya antepone `window.__assetBase` a todos los assets: poner ahí la URL absoluta del CDN casi no exige tocar código. **Las rutas Express (`/api/*`, `/health`) no envían cabeceras CORS.**

Cosas a tener en cuenta:
- `server/buildId.js` hace un hash de `client/` (sin `assets`) y `shared/`. El navegador recarga si el hash del servidor difiere del suyo. El servidor del juego **debe tener el mismo código que el CDN** (mismo commit) o se recargará en bucle.
- `server/index.js:123` carga con Rapier los GLB de `client/assets/models/structures/` (23 MB) en el arranque; si faltan, el servidor sigue con cajas de colisión simples (aviso en el registro) y el comportamiento cambia respecto a la versión local.

## 2. Perfil de carga del servidor (medido)

Método: `server/index.js` real en el puerto 3999 (reposo) y un banco aparte (`GameRoom` + `NavService` + Rapier, 6 humanos inmóviles + 8 bots, `easy`). Equipo de desarrollo; en un vCPU gratuito de ARM cuenta con 2–3 veces más tiempo por tick **(estimación)**.

| Situación | RSS | CPU |
|---|---|---|
| Arranque, hasta 14 s | 170 → 435 MB | ~9 s de CPU en 8 s (varios hilos) |
| Pico mientras se arma la malla de bots (Cocora ~17 s, Malecón ~37 s) | **580 MB (servidor) / 625–675 MB (banco con mapa y partida)** | ~50 s de CPU acumulada en 45 s |
| Reposo en lobby, sin jugadores | **~283 MB** estable | ~0 (0,1 s por 20 s) |
| Partida Cocora, 14 jugadores | **~430 MB** | tick p50 2,0 ms, p95 ~4 ms, máx 26 ms (presupuesto: 50 ms) |
| Partida Malecón, 14 jugadores | **~470 MB** | tick p50 1,2–2,8 ms, p95 ~5 ms |

- **Tick:** 20 Hz (`TICK_RATE`; 100 muestras cada 5 s), con una física interna a 60 Hz. Usa ~4–10 % de un núcleo con 14 jugadores. El hilo principal no es el cuello de botella; el cuello son los ~35 s de CPU en ráfaga al armar el mapa y la malla.
- **Reposo:** sin jugadores el servidor no gasta CPU (el temporizador sigue vivo pero no hace trabajo), pero **no devuelve la memoria**: se queda en ~280 MB. No hay bots hasta que empieza una partida.
- **Cuello de botella real: memoria y arranque.** `enableMapAhead()` prepara el mapa siguiente y la malla de navegación; con 512 MB el proceso moriría por falta de memoria en ese pico. Con `NAV=0` los bots esquivan sin malla y el pico bajaría, **pero no lo medí**.
- **Arranque en frío:** ~14 s hasta responder `/health`, más 17 s (Cocora) o 37 s (Malecón) hasta que los bots navegan bien.
- **Red:** no medí el ancho de banda real (mi banco usa sockets falsos). Las instantáneas van en binario sin `deflate` a 20 Hz; el límite de entrada es 64 KB por mensaje. Medir con 2–3 navegadores reales antes de decidir el límite de transferencia del host.
- **Conexiones:** latido cada 10 s con espera de 20 s (`pingInterval`/`pingTimeout`). Reconexión con ficha (`server/connections.js`) y descarte de lo emitido sin conexión. El cliente va directo por WebSocket (5 s) y cae a sondeo tras 2 fallos. Detrás de un proxy hay que fijar `TRUST_PROXY=1`.
- **TLS:** el servidor no termina SSL. Una página `https://` solo puede abrir `wss://`, así que el backend **debe estar detrás de HTTPS** (el propio host, Caddy/nginx o un túnel). Con `http://` en el CDN no habría problema, pero Cloudflare Pages y las demás fuerzan HTTPS.

## 3. Hosting gratuito

### Frontend estático
| Opción | Límites relevantes | Veredicto |
|---|---|---|
| **Cloudflare Pages** | 25 MiB por archivo; 20.000 archivos en plan gratis (con Wrangler; 1.000 si se arrastra a la web); ancho de banda sin tope publicado. Sin `bollo_yuca.glb` todo cabe. | **Recomendado.** ([límites](https://developers.cloudflare.com/pages/platform/limits)) |
| GitHub Pages | 1 GB por sitio, 100 MB por archivo, ~100 GB/mes de ancho de banda (blando) **(sin verificar: la búsqueda no lo confirmó)** | Sirve, pero el uso de un juego de ~125 MB por jugador puede acercarse al límite |
| Netlify | Planes por créditos: 300 créditos/mes con tope duro; las fuentes discrepan (1 GB, ~15 GB o 100 GB de ancho de banda). Cada jugador nuevo descarga >100 MB | **Evitar:** el ancho de banda es la restricción más probable ([doc](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/)) |

El peso por jugador nuevo es de ~125–170 MB sin comprimir (el lobby precarga casi todos los modelos). En Cloudflare lo absorbe el CDN; en cualquier servidor del juego sería lo que más ancho de banda gaste.

### Servidor Node + WebSocket
| Opción | Cabe en RAM/CPU | Problemas concretos |
|---|---|---|
| **Tu PC + Cloudflare Tunnel** | Sí | Solo está activo mientras tu PC lo esté; el túnel rápido cambia de URL en cada arranque. El código ya prevé `TRUST_PROXY` y `PUBLIC_URL`. El mejor punto de partida para pruebas |
| **Oracle Cloud Always Free (ARM A1)** | Sí, si se conserva ≥2 OCPU / 12 GB | Se reporta que desde mediados de 2026 Oracle bajó el plan de 4 OCPU / 24 GB a ~2 OCPU / 12 GB y desactivó instancias que excedían el límite (fuentes secundarias y foros; **verificar en la consola**) ([InfoQ](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)). Reclama instancias "inactivas" (CPU p95 <20 % durante 7 días): este servidor en reposo lo está. Alta de cuenta con tarjeta y a veces sin capacidad en la región. Hay que poner HTTPS (Caddy). Sin problemas de ARM: todo es WASM |
| Render (gratis) | **No** | 512 MB y 0,1 CPU: el pico (≥580 MB) lo mata. Se duerme a los 15 min sin tráfico (cuenta también el tráfico WebSocket) y despertar tarda ~1 min más 14–37 s de mapa ([doc](https://render.com/docs/free)) |
| Fly.io | Depende de pago | Ya no hay plan gratuito para cuentas nuevas: solo una prueba corta (2 h o 7 días) y luego tarjeta; una máquina de 1 GB cuesta unos pocos dólares al mes **(precio sin verificar)** ([prueba](https://fly.io/docs/about/free-trial/)) |
| Hugging Face Spaces (Docker, CPU Basic: 2 vCPU, 16 GB) | Sí en RAM | Expuesto por un solo puerto (7860). Se duerme a las 48 h sin visitas. Los foros de 2026 hablan de restricciones a CPU Basic gratis y de que podría exigir PRO **(sin verificar)**; nada dice cómo se tratan los WebSocket largos ([doc](https://huggingface.co/docs/hub/en/spaces-overview)) |
| Koyeb | Dudoso | Las fuentes discrepan sobre si sigue habiendo cómputo gratis; el que se citaba tenía 512 MB (insuficiente) |
| Railway | No | Prueba de un solo uso de 5 USD y luego ~1 USD/mes de crédito: no alcanza para un proceso permanente ([doc](https://docs.railway.com/pricing/free-plan)) |

## 4. Arquitectura recomendada

```
Jugador ─ HTTPS ─▶ Cloudflare Pages   (client/ + shared/ + vendor + 8 archivos de Modelos 3D, sin bollo_yuca.glb)
        └─ WSS ──▶ Backend Node       (server/ + shared/ + client/ sin assets salvo structures/*.glb)
                   · Pruebas: PC propia + Cloudflare Tunnel
                   · Permanente: Oracle Always Free (ARM) + Caddy (HTTPS automático)
```

El backend se puede dejar también sirviendo todo (como hoy) como plan B: el cliente seguiría funcionando contra su propio origen.

## 5. Qué parametrizar antes de subir

Cambios de código (no hechos; los hará quien lo apruebe). Todos pequeños:

1. **URL del servidor en el cliente:** una constante (p. ej. `window.__serverUrl`, definida en `index.html`) usada en `network.js:75` como `window.io(SERVER_URL, initialSocketOptions())`. Vacía = mismo origen, como ahora.
2. **`/api/next-seed` (`main.js:255`) y `/api/client-error` (`errorLog.js:11`):** anteponer la misma URL. Mientras no se haga, el mapa puede no coincidir con el del servidor.
3. **CORS en Express** para `/api/*` y `/health` (hoy solo lo tiene Socket.IO), con el dominio de Pages como origen permitido. Cambiar `cors: { origin: '*' }` en `server/index.js:63` por ese dominio.
4. **`<script src="/socket.io/socket.io.js">` (`index.html:651`):** copiar `node_modules/socket.io/client-dist/socket.io.min.js` (2 MB en total) al CDN, o apuntar a `SERVER_URL + '/socket.io/socket.io.js'`.
5. **Script de empaquetado del frontend** (nuevo, hoy no existe): copia a una carpeta `web-dist/` el `client/` sin `assets/models/characters/bollo_yuca.glb`, `shared/`, las librerías `/vendor/*` que usa el importmap y los 8 archivos de `Modelos 3D/`, y genera `index.html` igual que `buildPage` (importmap con prefijo, `window.__assetBase`). Más sencillo: arrancar el servidor local, espejar con `wget -r` lo que sirve (`/` y `/v/<versión>/…`) y subir ese resultado. Añadir `_headers` de Pages con `Cache-Control: public, max-age=31536000, immutable` bajo `/v/*` y `no-cache` para `index.html`. Contar archivos: `three/examples/jsm` tiene 510; copiar solo los importados.
6. Aviso `settingsMenu.js:73`: opcional.

Variables de entorno del servidor: `PORT`, `HOST=0.0.0.0`, `TRUST_PROXY=1`, `PUBLIC_URL=https://<tu dominio>`, `MAX_PLAYERS=8` (pruebas con amigos), `ADMIN_PASSWORD` (activa `/admin`), `ERROR_LOG_DIR`, y opcionalmente `NAV=0` si la RAM aprieta (sin medir).

Para el backend: `node --max-old-space-size=…` no hace falta; sí 2 GB de RAM mínimo, `npm ci --omit=dev`, y mismo commit que el CDN.

## 6. Qué limpiar o ignorar antes del deploy

- Excluir `client/assets/models/characters/bollo_yuca.glb` (39,2 MB) del frontend y del servidor.
- Excluir del backend todo `client/assets/` salvo `models/structures/` (los que usa `ERA_STRUCTURE_MODELS`; la carpeta pesa 23 MB y ahí está `stone_bridge.glb`, que pesa solo 0,16 MB).
- Excluir del frontend: `server/`, `desktop/`, `tools/`, `test/`, `docs/`, `dist/`, `logs/`, `Mapas/`, `meshy_output/`, `descarga_mensual/`, y todo `Modelos 3D/` salvo los 8 archivos indicados.
- Opcional: `arbol_navidad.glb` (4,3 MB) tiene versión `_lod`; revisar si el evento de Navidad sigue activo antes de recortar.

## 7. Pasos para probar gratis con amigos

**Fase 0 — sin tocar código (hoy):**
1. En tu PC: `npm start` (puerto 3000), con `TRUST_PROXY=1`.
2. Instalar `cloudflared` y ejecutar `cloudflared tunnel --url http://localhost:3000`. Entrega una URL `https://….trycloudflare.com` con `wss` incluido. Compártela con 3–6 amigos.
3. Límite: todos los assets salen por tu conexión de subida (~125 MB por jugador nuevo). Con la caché de un año de `/v/<versión>/…` solo la primera visita pesa.

**Fase 1 — frontend en Cloudflare Pages (tras los cambios de la sección 5):**
1. Generar `web-dist/` y subirlo con `npx wrangler pages deploy web-dist`.
2. Dejar el túnel (o Oracle) solo para el WebSocket y `/api/*`; `SERVER_URL` apunta a él.
3. Probar con 2 navegadores: mismo mapa, buildId igual, sin errores CORS en consola.

**Fase 2 — servidor permanente (opcional):** crear la instancia Oracle A1 (comprobar primero en la consola cuántos OCPU/GB deja el plan), abrir 80/443, instalar Node 22+ y Caddy con el dominio, `npm ci --omit=dev`, y un servicio `systemd` con el `.env`.

## 8. Qué no se pudo comprobar
- Ancho de banda real de las instantáneas por jugador.
- Memoria con `NAV=0`.
- Rendimiento en ARM (solo se midió x64 de escritorio).
- Límites de GitHub Pages, precio actual de Fly.io, plan vigente de Oracle y de Hugging Face (fuentes en conflicto o no oficiales).
