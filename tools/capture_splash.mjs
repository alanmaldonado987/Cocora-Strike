// tools/capture_splash.mjs
// Servidor auxiliar para generar el arte de la pantalla de carga (client/assets/ui/splash.jpg) con los modelos
// reales del juego: sirve el cliente igual que el servidor del juego y recibe la imagen que la página dibuja.
//
// Uso:
//   node tools/capture_splash.mjs            (puerto 3002)
//   Abrir http://localhost:3002/?debug, esperar a que cargue y en la consola:
//     await import('/__splash-scene.js').then((m) => m.captureSplash())
//   tools/splash_scene.js compone la escena, la dibuja a 1920x1080 y la envía a POST /__splash, que la guarda en
//   client/assets/ui/splash.jpg. El fondo del lobby (sin personajes):
//     await import('/__splash-scene.js').then((m) => m.captureLobbyBackground())
// Solo para desarrollo: no forma parte del servidor del juego.

import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3002;
const OUT = path.join(ROOT, 'client', 'assets', 'ui', 'splash.jpg');

const app = express();
const server = http.createServer(app);
new Server(server); // la página crea su socket al arrancar: aquí solo hace falta que exista

const nm = (...p) => path.join(ROOT, 'node_modules', ...p);
app.use('/vendor/three', express.static(nm('three', 'build')));
app.use('/vendor/three-addons', express.static(nm('three', 'examples', 'jsm')));
app.use('/vendor/three-mesh-bvh', express.static(nm('three-mesh-bvh', 'build')));
app.use('/vendor/animouse', express.static(nm('animouse', 'dist')));
app.use('/vendor/ferrsign', express.static(nm('ferrsign', 'dist')));
app.use('/vendor/delaunator', express.static(nm('delaunator')));
app.use('/vendor/robust-predicates', express.static(nm('robust-predicates')));
app.use('/vendor/rapier', express.static(nm('@dimforge', 'rapier3d-deterministic-compat', 'dist')));
app.use('/vendor/three.quarks', express.static(nm('three.quarks', 'dist')));
app.use('/vendor/quarks.core', express.static(nm('quarks.core', 'dist')));
app.use('/vendor/postprocessing', express.static(nm('postprocessing', 'build')));
app.use(['/Modelos 3D', '/Modelos%203D'], express.static(path.join(ROOT, 'Modelos 3D')));
app.use('/shared', express.static(path.join(ROOT, 'shared')));
app.use(express.static(path.join(ROOT, 'client')));

app.get('/__splash-scene.js', (_req, res) => res.type('text/javascript').sendFile(path.join(ROOT, 'tools', 'splash_scene.js')));
// Escena de tools/capture_cargas.mjs (vistas por mapa y splash de 4 columnas)
app.get('/__carga-scene.js', (_req, res) => res.type('text/javascript').sendFile(path.join(ROOT, 'tools', 'carga_scene.js')));
// ?name=lobby_bg guarda el fondo del lobby; sin nombre, el arte de la pantalla de carga
// ?name=preview: prueba de encuadre, fuera del juego (meshy_output no va a git)
const OUTPUTS = {
  splash: OUT,
  lobby_bg: path.join(ROOT, 'client', 'assets', 'ui', 'lobby_bg.jpg'),
  preview: path.join(ROOT, 'meshy_output', 'splash-preview.jpg')
};
app.post('/__splash', express.raw({ type: 'image/jpeg', limit: '20mb' }), (req, res) => {
  const out = OUTPUTS[req.query.name] || OUT;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, req.body);
  console.log(`[splash] guardado ${path.relative(ROOT, out)} (${Math.round(req.body.length / 1024)} KB)`);
  res.json({ ok: true, bytes: req.body.length });
});

server.listen(PORT, () => console.log(`[splash] http://localhost:${PORT}/?debug`));
