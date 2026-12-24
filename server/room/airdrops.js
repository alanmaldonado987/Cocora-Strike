// server/room/airdrops.js
// Paquete de suministros (como el de CoD): cada cierto tiempo un C-130 cruza el mapa a baja altura y deja caer
// en paracaídas una caja militar con armas buenas, munición, vendas y botiquines, dentro de la zona segura.
// El servidor decide la ruta y los tiempos y los anuncia una vez (AIRDROP_INBOUND): cada cliente anima el avión y
// la caja con esos datos, sin más tráfico. Al tocar suelo la caja pasa a ser botín normal (spawnCrate) y se avisa
// con AIRDROP_LANDED. Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { PLAYER_STATE, isScenarioMapId } from '../../shared/mapData.js';
import { S2C, quantize } from '../../shared/protocol.js';
import { buildAirdropContents } from '../../shared/crate.js';
import { dsin, dcos } from '../../shared/detMath.js';

export const AIRDROP_CONFIG = Object.freeze({
  firstAfterSec: 150, // primer paquete: cuando ya casi todos aterrizaron y se armaron
  everySec: 180,
  maxPerMatch: 4,
  practiceFirstAfterSec: 25, // en práctica, pronto y seguido, para probarlo
  practiceEverySec: 75,
  practiceMax: 20,
  planeSpeed: 70, // m/s
  approachDist: 420, // m que recorre el avión antes y después del punto de lanzamiento
  altitude: 120, // m sobre el punto de caída
  descentSpeed: 6.5, // m/s con el paracaídas abierto
  safeRadiusFraction: 0.55 // el punto de caída cae dentro de este tanto del radio de la zona segura
});

export const airdropMethods = {
  resetAirdrops() {
    const cfg = AIRDROP_CONFIG;
    this.airdrops = [];
    this.airdropCount = 0;
    this.nextAirdropId = 1;
    this.airdropTimer = this.practice ? cfg.practiceFirstAfterSec : cfg.firstAfterSec;
  },

  /** Punto de caída en tierra firme dentro de la zona segura (unos cuantos intentos al azar). */
  pickAirdropTarget(rng = () => this.random()) {
    const s = this.storm;
    const r = Math.max(20, (s?.radius ?? 200) * AIRDROP_CONFIG.safeRadiusFraction);
    let best = null;
    for (let i = 0; i < 16; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * r;
      const x = (s?.centerX ?? 0) + dcos(a) * d;
      const z = (s?.centerZ ?? 0) + dsin(a) * d;
      const y = this.map.getFloorBelowY ? this.map.getFloorBelowY(x, 400, z) : this.map.getGroundHeightAt(x, z);
      best = { x, y, z };
      if (!this.map.isInWater?.(x, y + 0.5, z)) break;
    }
    return best;
  },

  /** Avión de suministros hacia `at` ({x, y, z}; el campo de pruebas) o a un punto al azar dentro de la zona segura. */
  launchAirdrop(now = this.now(), rng = () => this.random(), at = null) {
    const cfg = AIRDROP_CONFIG;
    const target = at ?? this.pickAirdropTarget(rng);
    const heading = rng() * Math.PI * 2;
    const dx = dsin(heading);
    const dz = dcos(heading);
    const altY = target.y + cfg.altitude;
    const dropInMs = (cfg.approachDist / cfg.planeSpeed) * 1000;
    const landInMs = dropInMs + (cfg.altitude / cfg.descentSpeed) * 1000;
    const drop = {
      id: `airdrop_${this.nextAirdropId++}`,
      tx: quantize(target.x, 2),
      ty: quantize(target.y, 2),
      tz: quantize(target.z, 2),
      sx: quantize(target.x - dx * cfg.approachDist, 2),
      sz: quantize(target.z - dz * cfg.approachDist, 2),
      ex: quantize(target.x + dx * cfg.approachDist, 2),
      ez: quantize(target.z + dz * cfg.approachDist, 2),
      altY: quantize(altY, 2),
      speed: cfg.planeSpeed,
      dropInMs: Math.round(dropInMs),
      landInMs: Math.round(landInMs),
      landAt: now + landInMs,
      contents: buildAirdropContents(rng),
      landed: false
    };
    this.airdrops.push(drop);
    this.airdropCount += 1;
    // A los clientes solo la ruta y los tiempos (el contenido se descubre al abrir la caja)
    const { id, tx, ty, tz, sx, sz, ex, ez, altY: alt, speed, dropInMs: dIn, landInMs: lIn } = drop;
    this.io.emit(S2C.AIRDROP_INBOUND, { id, tx, ty, tz, sx, sz, ex, ez, altY: alt, speed, dropInMs: dIn, landInMs: lIn });
    return drop;
  },

  updateAirdrops(dt, now = this.now()) {
    if (!this.airdrops) this.resetAirdrops();
    if (isScenarioMapId(this.map?.mapId)) return; // sin paquetes aéreos en los escenarios
    const cfg = AIRDROP_CONFIG;
    // Solo cuando ya hay alguien en tierra (no mientras todos siguen en el avión de salto)
    const anyoneLanded = [...this.players.values()].some((p) => p.alive && !p.isDummy && p.state === PLAYER_STATE.GROUND);
    const max = this.practice ? cfg.practiceMax : cfg.maxPerMatch;
    if (anyoneLanded && this.airdropCount < max) {
      this.airdropTimer -= dt;
      if (this.airdropTimer <= 0) {
        this.launchAirdrop(now);
        this.airdropTimer = this.practice ? cfg.practiceEverySec : cfg.everySec;
      }
    }
    for (const drop of this.airdrops) {
      if (drop.landed || now < drop.landAt) continue;
      drop.landed = true;
      const crate = this.spawnCrate(drop.contents, drop.tx, drop.ty, drop.tz, { airdrop: true });
      this.io.emit(S2C.AIRDROP_LANDED, { id: drop.id, lootId: crate?.id ?? null, x: crate?.x ?? drop.tx, y: crate?.y ?? drop.ty, z: crate?.z ?? drop.tz });
    }
    // El avión ya salió del mapa y la caja aterrizó: se olvida
    this.airdrops = this.airdrops.filter((d) => !d.landed);
  }
};
