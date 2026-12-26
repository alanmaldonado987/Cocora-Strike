# Ejecutables de escritorio y servidor web

Cocora Strike se reparte en dos programas que se ejecutan por separado:

| Programa | Qué es | Desde el código | Instalador |
| --- | --- | --- | --- |
| **Cocora Strike Servidor** | Servidor dedicado con un panel: encender, apagar, puerto, acceso, dirección pública, proxy, jugadores conectados y registro | `npm run servidor` | `npm run dist:servidor` → `dist/servidor/CocoraStrike-Servidor-Setup-<versión>.exe` |
| **Cocora Strike** (cliente) | Solo el juego. Al abrir busca un servidor en este equipo (`localhost:3000`); si no hay, pide la IP, el nombre o la URL y el puerto (red local, Internet, proxy o túnel) | `npm run cliente` | `npm run dist:cliente` → `dist/cliente/CocoraStrike-Setup-<versión>.exe` |

`npm run dist:win` genera los dos. El cliente carga el juego desde el servidor al que se conecta, así que siempre van
en la misma versión. También se puede jugar desde un navegador en `http://IP:puerto`.

El servidor que corre por dentro es el de Rust. `npm run dist:servidor` lo compila solo; antes de `npm run servidor` hay que
correr `npm run compilar:servidor`.

La primera vez que se abre a la red, Windows pregunta si deja pasar a `cocora-server`: es otro programa para el firewall, y el
permiso de la versión anterior no le sirve.

## Servidor web (VPS / nube)

El servidor es el mismo de `npm start` (`rust/cocora-server`): los pasos para un VPS están en el
[README](../README.md#modo-2--servidor-en-un-vps-o-en-la-nube). Se configura con
variables de entorno o un archivo `.env` en la raíz (ver [.env.example](../.env.example)): `PORT`, `HOST`,
`PUBLIC_URL`, `TRUST_PROXY`, `LOG_CONNECTIONS`.

**Administración web**: con `ADMIN_PASSWORD` definida, el mismo panel del ejecutable queda en `/admin/` (usuario
`ADMIN_USER`, por defecto `admin`). Se puede limitar por IP o red con `ADMIN_ALLOWED_IPS` (por ejemplo
`203.0.113.7,192.168.1.0/24`). En la web el panel muestra estado, jugadores, direcciones y registro; la configuración
se lee del entorno y se aplica al reiniciar el proceso. Lo único que cambia en caliente es el registro de entradas y salidas.

Detrás de nginx/Caddy/Cloudflare Tunnel: `TRUST_PROXY=1`, `HOST=127.0.0.1` si el proxy corre en la misma máquina,
`PUBLIC_URL=https://tu-dominio` y que el proxy deje pasar WebSocket (`Upgrade`/`Connection`).

## Archivos

- `panel/`: panel (HTML, CSS y JS) compartido por la app de escritorio y la web. `web.js` lo conecta a la API
  de `rust/cocora-server/src/admin.rs`; en la app de escritorio lo conecta el preload por IPC.
- `desktop/server/`: proceso principal del servidor de escritorio y `serverProcess.js`, que
  corre `cocora-server` con `--panel`: recibe su estado cada segundo por la salida estándar y, al cerrarle la entrada, guarda la
  grabación y se cierra. Si el programa se cae, el servidor se cierra solo.
- `desktop/client/`: proceso principal del cliente, pantalla de conexión y preload (`window.cocoraDesktop`).
- `desktop/common/`: ajustes del cliente y del servidor, dirección del servidor e identidad de cada app.
- `electron-builder.servidor.json` / `electron-builder.cliente.json`: empaquetado de cada uno. Una librería nueva que sirva
  `rust/cocora-server/src/archivos.rs` va también en `extraResources` (lo revisa `test/desktopServer.test.js`).

Datos de cada app: `%APPDATA%/Cocora Strike/` (ajustes del cliente) y `%APPDATA%/Cocora Strike Servidor/`
(`server-settings.json`, `server.log`, `logs/` con los errores y, con `COCORA_GRABAR=1`, `recordings/`).

## Fotogramas (cliente)

Ajustes → Gráficos → **Sincronización con la pantalla (vsync)**: activada, los FPS llegan hasta los Hz del monitor;
desactivada, la gráfica dibuja todo lo que puede (menos retraso, puede haber tearing). Cambiarla reinicia el cliente.
La GPU dedicada se pide siempre (`force_high_performance_gpu`).

## Iconos

`icon.svg` (cliente) e `icon-servidor.svg` (servidor). Regenerar los PNG de 512 px:
`node -e "import('sharp').then(({default:s})=>s('desktop/icon.svg').resize(512,512).png().toFile('desktop/icon.png'))"`
(igual con `icon-servidor`).
