// Visor de los modelos de `Modelos 3D/Colombia/`.
// Uso: node tools/colombia/visor.mjs   (puerto 3190, otro con PORT)
//   http://localhost:3190/?m=castillo_san_felipe.glb
//   http://localhost:3190/?ciudad=barranquilla
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASTILLO_CHUNK } from '../../shared/map/scenarios/castillo.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const models = path.join(root, 'Modelos 3D', 'Colombia');
const three = path.join(root, 'node_modules', 'three');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };

const PAGE = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Visor Colombia</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:#9fc4e6;font:13px system-ui}#i{position:fixed;left:8px;top:8px;background:#0008;color:#fff;padding:6px 9px;border-radius:6px;white-space:pre}#menu{position:fixed;right:8px;top:8px;background:#0008;color:#fff;padding:6px 9px;border-radius:6px}#menu a{color:#ffd76a}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><div id="i">cargando…</div><div id="menu"><a href="/?m=castillo_san_felipe.glb">Castillo San Felipe</a> · <a href="/?ciudad=barranquilla">Barranquilla</a></div><script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const q = new URLSearchParams(location.search);
const CHUNK = __CHUNK__;
const info = document.getElementById('i');
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc4e6);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.05, 80000);
const controls = new OrbitControls(camera, renderer.domElement);
const sun = new THREE.DirectionalLight(0xfff2dd, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target, new THREE.HemisphereLight(0xcfe3ff, 0x6b6253, 0.7));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const load = (url) => new Promise((ok, bad) => loader.load(url, (g) => ok(g.scene), undefined, bad));
let tris = 0;
const count = (o) => o.traverse((m) => { if (m.isMesh) { tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; m.castShadow = m.receiveShadow = true; } });
function frame(box, dir = [1, 0.6, 1]) {
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
  controls.target.copy(c);
  camera.position.copy(c).add(new THREE.Vector3(...dir).normalize().multiplyScalar(r * 2.1));
  sun.position.copy(c).add(new THREE.Vector3(-0.5, 0.9, 0.35).multiplyScalar(r * 2));
  sun.target.position.copy(c);
  const s = sun.shadow.camera; s.left = s.bottom = -r * 1.2; s.right = s.top = r * 1.2; s.near = r * 0.1; s.far = r * 5; s.updateProjectionMatrix();
}
window.__view = (px, py, pz, tx, ty, tz, shadowR) => {
  camera.position.set(px, py, pz); controls.target.set(tx, ty, tz); controls.update();
  if (shadowR) {
    sun.position.set(tx - shadowR, ty + shadowR * 1.8, tz + shadowR * 0.7); sun.target.position.set(tx, ty, tz);
    const s = sun.shadow.camera; s.left = s.bottom = -shadowR; s.right = s.top = shadowR; s.near = 1; s.far = shadowR * 6; s.updateProjectionMatrix();
  }
};
if (q.get('ciudad')) {
  const dir = '/m/' + q.get('ciudad') + '/';
  const man = await (await fetch(dir + 'manifest.json')).json();
  const solo = q.get('solo') ? new Set(q.get('solo').split(',')) : null;
  const box = new THREE.Box3();
  let n = 0;
  for (const t of man.tiles) {
    if (solo && !solo.has(t.id)) continue;
    const o = await load(dir + t.file);
    count(o); scene.add(o); box.expandByObject(o);
    info.textContent = 'cuadros ' + (++n) + '/' + (solo ? solo.size : man.tiles.length);
  }
  scene.fog = new THREE.Fog(0x9fc4e6, 4000, 45000);
  frame(box, [0.2, 0.55, 1]);
  info.textContent = man.name + '\\n' + Math.round(tris).toLocaleString('es') + ' triángulos\\n' + man.credit;
} else {
  const o = await load('/m/' + (q.get('m') || 'castillo_san_felipe.glb'));
  // El castillo va en cuadrantes, cada uno alrededor de su centro: el juego los coloca (scenarioPieces); aquí también
  for (const c of o.children) { const m = /^castillo_(-?\\d+)_(-?\\d+)$/.exec(c.name); if (m) c.position.set((+m[1] + 0.5) * CHUNK, 0, (+m[2] + 0.5) * CHUNK); }
  o.updateMatrixWorld(true);
  count(o); scene.add(o);
  frame(new THREE.Box3().setFromObject(o));
  info.textContent = (q.get('m') || 'castillo_san_felipe.glb') + '\\n' + Math.round(tris).toLocaleString('es') + ' triángulos';
}
window.__ready = true;
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
</script></body></html>`;

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let file = null;
  if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': TYPES['.html'] }); res.end(PAGE.replace('__CHUNK__', String(CASTILLO_CHUNK))); return; }
  if (url.pathname.startsWith('/three/')) file = path.join(three, decodeURIComponent(url.pathname.slice(7)));
  else if (url.pathname.startsWith('/m/')) file = path.join(models, decodeURIComponent(url.pathname.slice(3)));
  const base = file && (file.startsWith(three) ? three : models);
  if (!file || !path.resolve(file).startsWith(base) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('no'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(Number(process.env.PORT) || 3190, () => console.log('Visor en http://localhost:' + (Number(process.env.PORT) || 3190)));
