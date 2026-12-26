# Cliente de escritorio y servidor web

El cliente es un programa aparte; el servidor se corre con `npm start`:

| Programa | Qué es | Desde el código | Instalador |
| --- | --- | --- | --- |
| **Cocora Strike** (cliente) | Solo el juego. Al abrir busca un servidor en este equipo (`localhost:3000`); si no hay, pide la IP, el nombre o la URL y el puerto (red local, Internet, proxy o túnel) | `npm run cliente` | `npm run dist:cliente` → `dist/cliente/CocoraStrike-Setup-<versión>.exe` |

`npm run dist:win` hace lo mismo que `dist:cliente`. El cliente carga el juego desde el servidor al que se conecta, así que siempre van
en la misma versión. También se puede jugar desde un navegador en `http://IP:puerto`.

La primera vez que se abre a la red, Windows pregunta si deja pasar a `cocora-server`: es otro programa para el firewall, y el
permiso de la versión anterior no le sirve.

## Servidor web (VPS / nube)

El servidor es el mismo de `npm start` (`rust/cocora-server`): los pasos para un VPS están en el
[README](../README.md#modo-2--servidor-en-un-vps-o-en-la-nube). Se configura con
variables de entorno o un archivo `.env` en la raíz (ver [.env.example](../.env.example)): `PORT`, `HOST`,
`PUBLIC_URL`, `TRUST_PROXY`, `LOG_CONNECTIONS`.

**Administración web**: con `ADMIN_PASSWORD` definida, hay un panel en `/admin/` (usuario
`ADMIN_USER`, por defecto `admin`). Se puede limitar por IP o red con `ADMIN_ALLOWED_IPS` (por ejemplo
`203.0.113.7,192.168.1.0/24`). En la web el panel muestra estado, jugadores, direcciones y registro; la configuración
se lee del entorno y se aplica al reiniciar el proceso. Lo único que cambia en caliente es el registro de entradas y salidas.

Detrás de nginx/Caddy/Cloudflare Tunnel: `TRUST_PROXY=1`, `HOST=127.0.0.1` si el proxy corre en la misma máquina,
`PUBLIC_URL=https://tu-dominio` y que el proxy deje pasar WebSocket (`Upgrade`/`Connection`).

## Archivos

- `panel/`: panel de administración web (HTML, CSS y JS). `web.js` lo conecta a la API de `rust/cocora-server/src/admin.rs`.
- `desktop/client/`: proceso principal del cliente, pantalla de conexión y preload (`window.cocoraDesktop`).
- `desktop/common/`: ajustes del cliente, dirección del servidor e identidad del programa.
- `electron-builder.cliente.json`: empaquetado del cliente, el único que se empaqueta.

Los ajustes del cliente quedan en `%APPDATA%/Cocora Strike/`.

## Fotogramas (cliente)

Ajustes → Gráficos → **Sincronización con la pantalla (vsync)**: activada, los FPS llegan hasta los Hz del monitor;
desactivada, la gráfica dibuja todo lo que puede (menos retraso, puede haber tearing). Cambiarla reinicia el cliente.
La GPU dedicada se pide siempre (`force_high_performance_gpu`).

## Icono

`icon.svg`. Regenerar el PNG de 512 px:
`node -e "import('sharp').then(({default:s})=>s('desktop/icon.svg').resize(512,512).png().toFile('desktop/icon.png'))"`
