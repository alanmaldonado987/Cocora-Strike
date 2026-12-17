// test/maleconMap.test.js
// Pruebas integrales de los 3 mapas independientes del "Gran Malecón del Río" (Barranquilla):
// - malecon_sur     (Sector Sur — escala 2.6, Entrada Sur y Puente Campiña)
// - malecon_central (Sector Central — Glorieta Calle 72, Skatepark y Estatua de Shakira)
// - malecon_norte   (Sector Norte — Zona Gastronómica, Pabellón de Cristal, Luna del Río, Carrusel y Caimán del Río)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MAP_SEED,
  MAP_CATALOG,
  MAP_IDS,
  generateMap,
  getFerrisCabinPose,
  ferrisCabinBoardable,
  ferrisLocalToWorld,
  stepCarouselRider,
  S2C,
  PLAYER_STATE
} from '../shared/mapData.js';
import { MALECON_DATA } from '../shared/map/maleconData.data.js';
import { GameRoom } from '../server/gameRoom.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MALECON_DIR = path.join(ROOT, 'client', 'assets', 'models', 'maps', 'malecon');

function createMockIo() {
  const events = [];
  return {
    events,
    emit(ev, payload) {
      events.push({ ev, payload });
    },
    to() {
      return {
        emit(ev, payload) {
          events.push({ ev, payload });
        }
      };
    }
  };
}

function createMockSocket(id) {
  const events = [];
  return {
    id,
    events,
    emit(ev, payload) {
      events.push({ ev, payload });
    }
  };
}

test('Gran Malecón: 3 mapas independientes empaquetados localmente (Sur, Central y Norte)', () => {
  for (const id of ['cocora', 'malecon_sur', 'malecon_central', 'malecon_norte']) {
    assert.ok(MAP_IDS.includes(id), `Falta ${id} en MAP_IDS`);
  }
  assert.equal(MAP_CATALOG.malecon_sur.shortName, 'MALECÓN SUR');
  assert.equal(MAP_CATALOG.malecon_central.shortName, 'MALECÓN CENTRAL');
  assert.equal(MAP_CATALOG.malecon_norte.shortName, 'MALECÓN NORTE');

  for (const sec of Object.values(MALECON_DATA.sectors)) {
    const full = path.join(MALECON_DIR, sec.transform.file);
    assert.ok(fs.existsSync(full), `Falta GLB local del Malecón: ${sec.transform.file}`);
    assert.ok(fs.statSync(full).size > 100_000, `GLB vacío o corrupto: ${sec.transform.file}`);
    assert.ok(sec.grassMeshName.length > 0, `Falta grassMeshName en ${sec.sectorKey}`);
    assert.ok(sec.vehicleSpawns.length >= 8, `Faltan spawns de vehículos en ${sec.sectorKey}`);
  }

  assert.equal(MALECON_DATA.sectors.south.transform.scale, 2.6);
  assert.equal(MALECON_DATA.sectors.central.transform.scale, 1);
  assert.equal(MALECON_DATA.sectors.north.transform.scale, 1);
  assert.equal(MALECON_DATA.sectors.north.nightLights.length, 6, 'Sector Norte debe registrar sus 6 luces nocturnas');
});

test('Gran Malecón: física compartida, barandas, río Magdalena y vegetación en cada sector', () => {
  for (const mapId of ['malecon_sur', 'malecon_central', 'malecon_norte']) {
    const map = generateMap(DEFAULT_MAP_SEED, mapId);
    assert.equal(map.mapId, mapId);
    assert.equal(map.waterLevel, -1.38);
    assert.equal(map.riverCurrentSpeed, 3.5);
    assert.ok(map.maleconTrees.length >= 100, `Faltan árboles destructibles en ${mapId}`);
    // La Zona Sur ya no tiene las bodegas viejas del GLB (ahí pasa el caño del levadizo); sus bodegas nuevas son fijas
    if (mapId !== 'malecon_sur') assert.ok(map.maleconDestructibles.length >= 6, `Pocos destructibles en ${mapId}`);
    assert.ok(map.maleconData.railingBoxes.length >= 10, `Pocas barandas en ${mapId}`);
    assert.ok(map.maleconData.palmsFlat.length / 4 >= 10, `Faltan palmeras en ${mapId}`);
    assert.ok(map.maleconData.mangrovesFlat.length / 4 >= 100, `Faltan manglares en ${mapId}`);
    assert.equal(map.isInWater(map.playerSpawn.x, 0.5, map.playerSpawn.z), false);
    // (en la Zona Sur, frente al malecón junto a la unión con el Norte: más al sur el lado río es plaza y césped)
    const [rwx, rwz] = mapId === 'malecon_sur' ? [420 * Math.SQRT1_2, 260 * Math.SQRT1_2] : [40, -40];
    assert.equal(map.isInWater(rwx, -1.38, rwz), true, `Río Magdalena debe detectarse como agua en ${mapId}`);
  }

  const north = generateMap(DEFAULT_MAP_SEED, 'malecon_norte');
  assert.equal(north.attractions.ferris.cabins.length, 24, 'Luna del Río debe tener 24 cabinas');
  assert.equal(north.attractions.ferris.angularSpeed, 0.035);
  assert.equal(north.attractions.carousel.angularSpeed, 0.18);
});

test('Gran Malecón Norte: selector en lobby, destrucción por explosivos, atracciones interactivas y Modo Noche', () => {
  const io = createMockIo();
  const room = new GameRoom(io);
  try {
    const sock = createMockSocket('host_1');
    room.addHumanPlayer(sock, 'Barranquillero');
    room.configureBots({ mapId: 'malecon_norte', timeOfDay: 'night', botCount: 0 });
    assert.equal(room.nextMapId, 'malecon_norte');
    assert.equal(room.timeOfDay, 'night');

    room.startGame({ practice: true, mapId: 'malecon_norte', timeOfDay: 'night' });
    assert.equal(room.map.mapId, 'malecon_norte');
    assert.equal(room.timeOfDay, 'night');

    const startedEv = io.events.find((e) => e.ev === S2C.GAME_STARTED);
    assert.equal(startedEv.payload.mapId, 'malecon_norte');
    assert.equal(startedEv.payload.timeOfDay, 'night');
    assert.ok(startedEv.payload.attractionState, 'GAME_STARTED debe incluir attractionState');

    // 1. Destrucción de un kiosco por onda expansiva
    const kiosk = room.map.maleconDestructibles.find((d) => /kiosk_01/i.test(d.name));
    assert.ok(kiosk, 'Debe existir destructible_kiosk_01 en Sector Norte');
    assert.equal(kiosk.destroyed, false);
    const [kx, ky, kz] = kiosk.pivot;
    room.damageMaleconDestructiblesByBlast(kx, ky + 1, kz, { radius: 12, damage: 250 });
    assert.equal(kiosk.destroyed, true);
    assert.ok(kiosk.colliders.every((c) => c.enabled === false), 'Los colisionadores del kiosco destruido deben apagarse');
    assert.ok(
      io.events.some((e) => e.ev === S2C.MALECON_PROP_DESTROYED && e.payload.id === kiosk.id),
      'Debe emitirse S2C.MALECON_PROP_DESTROYED'
    );

    // 2. Luna del Río: abrir puerta de cabina, subir y heredar el movimiento al girar
    const p = room.players.get('host_1');
    p.state = PLAYER_STATE.GROUND;
    const ferris = room.map.attractions.ferris;
    // Se aborda la cabina que está abajo, en el andén (ferrisCabinBoardable)
    room.attractionClockSec = 0;
    let ci = 1;
    while (ci < ferris.cabins.length && !ferrisCabinBoardable(ferris, ci, 0)) ci++;
    assert.ok(ferrisCabinBoardable(ferris, ci, 0), 'hay una cabina abajo');
    const pose0 = getFerrisCabinPose(ferris, ci, 0);
    const door0 = ferrisLocalToWorld(ferris, pose0, 0, 1.6); // en la losa, frente a la puerta
    p.x = door0.x;
    p.y = room.map.getGroundHeightAt(door0.x, door0.z, 1);
    p.z = door0.z;

    room.handleInteractAttraction('host_1', { attraction: 'ferris', action: 'toggle_door', cabinIndex: ci });
    assert.equal(ferris.cabinDoorsOpen[ci - 1], true, 'La puerta de la cabina debe abrirse');

    room.handleInteractAttraction('host_1', { attraction: 'ferris', action: 'enter', cabinIndex: ci });
    assert.equal(p.ridingAttraction?.type, 'ferris');

    room.attractionClockSec = 20;
    room.updatePlayerAttractionRide(p, 0.05);
    const pose20 = getFerrisCabinPose(ferris, ci, 20);
    assert.ok(Math.hypot(p.x - pose20.x, p.y - pose20.riderY, p.z - pose20.z) < 0.4, 'va adentro de la cabina');
    assert.ok(Math.hypot(pose20.x - pose0.x, pose20.y - pose0.y) > 4.0, 'La cabina debe haberse desplazado al girar');
    // En el aire no se baja
    room.handleInteractAttraction('host_1', { attraction: 'ferris', action: 'exit', cabinIndex: ci });
    assert.equal(p.ridingAttraction?.type, 'ferris');

    // 3. Carrusel Veneciano: subir y heredar rotación en Y (0.18 rad/s)
    room.attractionClockSec = (2 * Math.PI) / ferris.angularSpeed; // vuelta entera: la cabina está otra vez abajo
    room.updatePlayerAttractionRide(p, 0.05);
    room.handleInteractAttraction('host_1', { attraction: 'ferris', action: 'exit', cabinIndex: ci });
    room.attractionClockSec += 2; // abre la puerta y sale
    room.updatePlayerAttractionRide(p, 0.05);
    assert.ok(!p.ridingAttraction);
    const car = room.map.attractions.carousel;
    p.x = car.centerWorld[0] + 2.5;
    p.y = car.deckY;
    p.z = car.centerWorld[2];
    const beforeX = p.x;
    const beforeZ = p.z;
    const stepped = stepCarouselRider(car, beforeX, beforeZ, 1.0);
    assert.ok(Math.abs(stepped.dYaw - 0.18) < 1e-6);
    room.updatePlayerAttractionRide(p, 1.0);
    assert.ok(Math.hypot(p.x - beforeX, p.z - beforeZ) > 0.35, 'El jugador en el carrusel debe girar con la plataforma');

    // 4. Modo Día/Noche unificado en vivo
    room.setTimeOfDay('day');
    assert.equal(room.timeOfDay, 'day');
    assert.ok(io.events.some((e) => e.ev === S2C.TIME_OF_DAY_CHANGED && e.payload.timeOfDay === 'day'));
  } finally {
    if (room.tickInterval) clearInterval(room.tickInterval);
    room.dispose?.();
  }
});

test('Malecón Sur: paseo ribereño ensanchado y Calle 72 sin paredes invisibles (mismo trazado que dibuja el cliente)', async () => {
  const layout = await import('../shared/map/maleconSouthLayout.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_sur');
  const profile = map.maleconData.roadProfile;
  const solidAt = (wx, wz, y = 1.0) =>
    map.colliders.queryNear(wx, wz, 0.05).filter((c) => {
      if (c.enabled === false || y < c.minY || y > c.maxY) return false;
      if (c.type === 'cylinder') return Math.hypot(wx - c.x, wz - c.z) <= c.r;
      return wx >= c.minX && wx <= c.maxX && wz >= c.minZ && wz <= c.maxZ;
    });
  const at = (cx, off) => layout.corridorToWorldXZ(cx, layout.sampleRoadProfileCz(profile, cx) + off);

  // El malecón ensanchado va de punta a punta del sector
  const full = layout.southPromenadeBands(140);
  assert.equal(full.k, 1);
  assert.ok(full.cycle[0] - full.cycle[1] > 3.3, 'ciclorruta de 3.4 m');
  assert.ok(full.green[0] - full.green[1] > 4.9 && full.trail[0] - full.trail[1] > 2.9, 'franja verde y sendero');
  assert.ok(Math.abs(map.getRiverEdgeCz(120) - (MALECON_DATA.sectors.south.riverEdgeProfile[20][1] - layout.SOUTH_WIDEN_EXTRA)) < 0.05);
  // La ciclorruta se abre hacia el río a la altura de la glorieta
  assert.ok(layout.southPromenadeBands(layout.CALLE72_CENTER_CX).cycle[0] < full.cycle[0] - 2);

  // El malecón ensanchado es suelo firme (no río) y se camina de la vía a la baranda sin chocar, salvo con la baranda
  for (const cx of [505.4, 510.3, -114.8, -175]) {
    const b = layout.southPromenadeBands(cx);
    for (const off of [(b.walk[0] + b.walk[1]) / 2, (b.cycle[0] + b.cycle[1]) / 2, (b.paver[0] + b.paver[1]) / 2, (b.trail[0] + b.trail[1]) / 2]) {
      const [x, z] = at(cx, off);
      assert.equal(map.isInWater(x, 0.3, z), false, `cx ${cx} off ${off.toFixed(1)}: no es río`);
      assert.deepEqual(solidAt(x, z).map((c) => c.tag), [], `cx ${cx} off ${off.toFixed(1)}: sin paredes invisibles`);
    }
    const [rx, rz] = at(cx, b.railCenter);
    assert.ok(solidAt(rx, rz).some((c) => c.tag === 'railing'), `cx ${cx}: la baranda del río choca`);
    const [wx, wz] = at(cx, b.railCenter - 1.5);
    assert.equal(map.isInWater(wx, -1.0, wz), true, `cx ${cx}: pasada la baranda está el río`);
  }

  // Ramal oeste de la Calle 72: la calzada y los andenes libres de punta a punta; la cerca sigue el ramal girado
  const frame = layout.calle72Frame(profile);
  for (let lz = 10; lz <= layout.CALLE72_ARM.roadEndLz - 2; lz += 2) {
    for (const lx of [-10.8, -6, 0, 6, 10.8]) {
      const [x, z] = layout.corridorToWorldXZ(...frame.toCorridor(lx, lz));
      assert.deepEqual(solidAt(x, z).map((c) => c.tag), [], `Calle 72 lx ${lx} lz ${lz}: sin paredes invisibles`);
    }
  }
  for (const side of [1, -1]) {
    const [x, z] = layout.corridorToWorldXZ(...frame.toCorridor(side * 11.4, 40));
    assert.ok(solidAt(x, z).length > 0, 'cerca del ramal en su borde real');
  }
  // Glorieta plana y pisable: nada sólido en el centro
  const [gx, gz] = layout.corridorToWorldXZ(frame.cx0, frame.cz0);
  assert.deepEqual(solidAt(gx, gz, 0.6), []);

  // Árboles que el cliente no planta (río, malecón ensanchado, Calle 72) no dejan colisión
  for (const t of map.maleconTrees) {
    const hidden = layout.isSouthTreeHidden(t.kind, t.x, t.z, profile, frame);
    assert.equal(t.destroyed, hidden);
    if (hidden) assert.equal(t.collider.enabled, false);
  }
});

test('Malecón Sur: Calle 72 → Campiña (fijo) → batiente que se levanta → rotonda de la Aleta del Tiburón', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_sur');
  const profile = map.maleconData.roadProfile;
  const at = (cx, off) => L.corridorToWorldXZ(cx, L.sampleRoadProfileCz(profile, cx) + off);
  const campina = L.SOUTH_CANALS.find((c) => c.id === 'campina');
  const batiente = L.SOUTH_CANALS.find((c) => c.id === 'batiente');

  // Orden a lo largo de la avenida
  assert.ok(L.CALLE72_CENTER_CX > campina.cx && campina.cx > batiente.cx && batiente.cx > L.ALETA.cx);
  const slabStart = L.CALLE72_CENTER_CX + L.CALLE72_ARM.slabMinLx;
  // Entre el puente de la Campiña y la glorieta: el bosque, la Calle 69 y el lado ciudad nuevo (la Calle 72 subió)
  assert.ok(slabStart - (campina.cx + campina.deckHalf) > 300);
  assert.ok(L.SOUTH_CITY.calle69.cx < slabStart && L.SOUTH_CITY.calle69.cx > campina.cx + campina.deckHalf, 'Calle 69 entre la Campiña y la Calle 72');
  assert.ok(campina.deckHalf * 2 === 56 && campina.halfWater * 2 === 50, 'caño de ~50 m con su puente fijo de 56 m');
  assert.ok(batiente.halfWater * 2 > 50 && batiente.cx - batiente.deckHalf - (L.ALETA.cx + L.ALETA.walkOuterR) > 20, 'levadizo junto a la Aleta');

  // Los caños cruzan bajo la avenida: agua a los lados del tablero, tablero firme encima
  for (const c of [campina, batiente]) {
    const [rx, rz] = at(c.cx, 0);
    assert.ok(Math.abs(map.getGroundHeightAt(rx, rz, 1) - 0.25) < 0.01, `${c.id}: la avenida pasa por el tablero`);
    // y por debajo del tablero el caño sigue: agua y fondo (no tierra maciza)
    assert.ok(map.getTerrainHeightAt(rx, rz) < -1.5, `${c.id}: hueco bajo el puente`);
    assert.equal(map.isInWater(rx, -1.6, rz), true, `${c.id}: agua bajo el puente`);
    assert.ok(map.getGroundHeightAt(rx, rz, -1.2) < -1.5, `${c.id}: quien nada abajo no se para en el tablero`);
    // Tierra adentro el caño sigue su cauce (serpentea)
    const center40 = L.southCanalCenterCx(c, 40);
    const [wx, wz] = at(center40, 40);
    assert.equal(map.isInWater(wx, -1.5, wz), true, `${c.id}: el caño tierra adentro es agua`);
    const [bx, bz] = at(center40 + L.southCanalHalfWidth(c, 40) + 4, 40);
    assert.equal(map.isInWater(bx, -1.5, bz), false, `${c.id}: la orilla es tierra`);
  }

  // El batiente: con el puente abajo se pasa; levantado, el hueco cae al caño y la baranda del tablero deja de chocar
  const [bx, bz] = at(batiente.cx, 0);
  map.updateSouthClock(10);
  assert.equal(L.southBasculeState(10).passable, true);
  assert.ok(Math.abs(map.getGroundHeightAt(bx, bz, 1) - 0.25) < 0.01);
  const open = L.BASCULE_CYCLE.closed + L.BASCULE_CYCLE.warning + L.BASCULE_CYCLE.raising + 2;
  // El puente ya no sube solo con el reloj: lo sube el mando de la caseta (aquí, subido hace un rato)
  map.updateSouthClock(open);
  assert.ok(map.getGroundHeightAt(bx, bz, 1) > 0, 'sin orden de la caseta el puente sigue abajo');
  L.commandBascule(map.southContext.bascule, open - L.BASCULE_CONTROL.warning - L.BASCULE_CONTROL.raising - 2, 'raise');
  map.updateSouthClock(open);
  const st = L.southBasculeState(open);
  assert.equal(st.phase, L.BASCULE_PHASE.OPEN);
  assert.equal(st.barriersDown, true);
  assert.ok(map.getTerrainHeightAt(bx, bz) < -1.5, 'el tablero levantado deja el caño abierto');
  assert.equal(map.isInWater(bx, -1.5, bz), true);
  const [rx, rz] = at(batiente.cx, (L.SOUTH_BRIDGE.walkEdge + L.SOUTH_BRIDGE.parapetOuter) / 2);
  assert.ok(map.colliders.queryNear(rx, rz, 0.4).some((c) => c.enabled === false), 'pretil del tablero apagado');
  // El campiña no se mueve nunca
  const [cx2, cz2] = at(campina.cx, 0);
  assert.ok(Math.abs(map.getGroundHeightAt(cx2, cz2, 1) - 0.25) < 0.01);
  map.southContext.bascule = L.createBasculeControl();
  map.updateSouthClock(10);
  assert.ok(map.colliders.queryNear(rx, rz, 0.4).some((c) => c.enabled !== false));

  // Sobre los caños solo pasa el puente: el malecón del lado río se corta, el agua llega abierta al río y el malecón
  // termina con baranda en cada orilla
  for (const c of [campina, batiente]) {
    const b = L.southPromenadeBands(c.cx);
    const [mx, mz] = at(c.cx, (b.paver[0] + b.paver[1]) / 2);
    assert.equal(map.isInWater(mx, -1.5, mz), true, `${c.id}: donde iba el malecón está la boca del caño`);
    const [dx, dz] = at(c.cx, -8.4);
    // andén del puente: se pisa arriba (losa) y por debajo pasa el agua del caño
    assert.ok(map.getGroundHeightAt(dx, dz, 1) > 0.2, `${c.id}: andén del puente`);
    assert.equal(map.isInWater(dx, -1.5, dz), true, `${c.id}: agua bajo el andén del puente`);
    for (const edge of L.southCanalCutSpan(c)) {
      const cx = edge + (edge < c.cx ? -0.15 : 0.15);
      const [ex, ez] = at(cx, (b.paver[0] + b.paver[1]) / 2);
      assert.ok(map.colliders.queryNear(ex, ez, 0.4).some((k) => k.tag === 'railing' && k.enabled !== false), `${c.id}: baranda de cierre`);
    }
  }

  // Rotonda de la Aleta: plaza elevada pisable, anillo vial y patas del arco con colisión
  const [acx, acz] = L.aletaCenter(profile);
  const [px, pz] = L.corridorToWorldXZ(acx, acz + 5);
  assert.ok(Math.abs(map.getTerrainHeightAt(px, pz) - L.ALETA.plazaTop) < 0.01);
  const [gx, gz] = L.corridorToWorldXZ(acx + 25, acz);
  assert.ok(Math.abs(map.getTerrainHeightAt(gx, gz) - L.ALETA.ringTop) < 0.01);
  for (const leg of L.ALETA.legs) {
    const [lx, lz] = L.corridorToWorldXZ(acx + leg.lx, acz + leg.lz);
    assert.ok(map.colliders.queryNear(lx, lz, 0.3).some((c) => c.enabled !== false && c.maxY >= leg.top - 0.01), 'pata del arco');
  }

  // Nada aparece en el agua de los caños, sobre el tablero del batiente ni en la plaza de la Aleta
  for (const s of [...map.vehicleSpawns, ...map.lootSpawns]) {
    const [scx, scz] = [(s.x + s.z) * Math.SQRT1_2, (-s.x + s.z) * Math.SQRT1_2];
    const c = L.southCanalAt(scx, 0);
    assert.ok(!c || (!c.bascule && Math.abs(scx - c.cx) > c.halfWater), `aparición en ${scx.toFixed(1)}`);
    assert.ok(L.aletaDistance(profile, scx, scz) > L.ALETA.walkOuterR, 'aparición fuera de la Aleta');
  }
});

test('Gran Malecón unido: los 3 sectores en un mapa, con la avenida, el río y las barandas empalmados', async () => {
  const U = await import('../shared/map/maleconUnified.js');
  const L = await import('../shared/map/maleconSouthLayout.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  assert.equal(map.mapId, 'malecon_rio');
  assert.ok(MAP_IDS.includes('malecon_rio'));
  const S = MALECON_DATA.sectors;
  const segs = U.UNIFIED_SEGMENTS;
  // Ventanas contiguas, en orden Central → Norte → Sur (reflejado: la Calle 72 pega con el Norte, la Aleta al final)
  assert.deepEqual(segs.map((s) => s.key), ['central', 'north', 'south']);
  for (let i = 1; i < segs.length; i++) assert.equal(U.segmentGlobalWindow(segs[i - 1])[1], U.segmentGlobalWindow(segs[i])[0]);
  const at = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  const roadCz = (seg, gcx) => {
    const lcx = U.segmentToLocalCx(seg, gcx);
    const prof = seg.key === 'central' && lcx < -40 ? [[-50, 15.44], [-30, 15.84]] : S[seg.key].roadProfile; // el perfil del Central sigue el ramal de la Calle 72 antes de -50
    return L.sampleRoadProfileCz(prof, lcx) + seg.shift[1];
  };
  for (let i = 1; i < segs.length; i++) {
    const joint = U.segmentGlobalWindow(segs[i])[0];
    // Avenida: el eje coincide a ambos lados de la unión
    assert.ok(Math.abs(roadCz(segs[i - 1], joint) - roadCz(segs[i], joint)) < 0.1, `avenida en la unión ${joint}`);
    // Río: el borde del agua no salta más de 1 m
    assert.ok(Math.abs(map.getRiverEdgeCz(joint - 0.5) - map.getRiverEdgeCz(joint + 0.5)) < 1, `río en la unión ${joint}`);
    // Se camina por la avenida y el malecón de un sector al otro (sin paredes invisibles), y hay baranda junto al río
    for (const g of [joint - 2, joint, joint + 2]) {
      const rc = roadCz(segs[i], g);
      for (const off of [0, -12, -20]) {
        const [x, z] = at(g, rc + off);
        const solid = map.colliders.queryNear(x, z, 0.05).filter((c) => c.enabled !== false && c.minY < 1 && c.maxY > 1 && (c.type === 'cylinder' ? Math.hypot(x - c.x, z - c.z) <= c.r : x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ));
        assert.deepEqual(solid.map((c) => c.tag), [], `unión ${joint}: libre en cz ${off}`);
        assert.equal(map.isInWater(x, 0, z), false);
        assert.ok(map.getTerrainHeightAt(x, z) > 0, 'suelo firme');
      }
    }
  }
  for (const gcx of [-650, -550, -430, -300, -150, -90, -1.4, 618.8, 679]) {
    const edge = map.getRiverEdgeCz(gcx);
    const near = map.colliders.queryNear(...at(gcx, edge + 1.5), 4).filter((c) => c.tag === 'railing' && c.enabled !== false);
    assert.ok(near.length > 0, `baranda del río en cx ${gcx}`);
  }
  // Atracciones del Norte y el batiente del Sur en su lugar del mapa unido
  const north = segs.find((s) => s.key === 'north');
  const [nox, noz] = U.segmentWorldOffset(north);
  assert.ok(Math.abs(map.attractions.ferris.pivotWorld[0] - (S.north.ferris.pivotWorld[0] + nox)) < 1e-6);
  assert.ok(Math.abs(map.attractions.ferris.pivotWorld[2] - (S.north.ferris.pivotWorld[2] + noz)) < 1e-6);
  const south = segs.find((s) => s.key === 'south');
  const bat = L.SOUTH_CANALS.find((c) => c.bascule);
  // Sur reflejado: su cx local va al revés en el mapa unido (Calle 72 junto al Norte, Aleta en el extremo)
  const [bx, bz] = at(U.segmentToGlobalCx(south, bat.cx), L.sampleRoadProfileCz(S.south.roadProfile, bat.cx) + south.shift[1]);
  assert.ok(U.segmentToGlobalCx(south, L.CALLE72_CENTER_CX) < U.segmentToGlobalCx(south, L.ALETA.cx), 'la Aleta queda al final');
  map.updateSouthClock(10);
  assert.ok(map.getGroundHeightAt(bx, bz, 1) > 0);
  L.commandBascule(map.southContext.bascule, 0, 'raise');
  map.updateSouthClock(L.BASCULE_CONTROL.warning + L.BASCULE_CONTROL.raising + 2);
  assert.ok(map.getGroundHeightAt(bx, bz, 1) < -1.5, 'el batiente se abre en el mapa unido');
  // La caseta queda en el marco unido junto al puente reflejado
  const cab = map.basculeCabinWorld;
  assert.ok(cab && Math.hypot(cab.x - bx, cab.z - bz) < 45, 'la caseta va junto al batiente en el mapa unido');
  map.southContext.bascule = L.createBasculeControl();
  map.updateSouthClock(10);
  // Árboles: ids únicos y su colisión apunta a ellos
  map.maleconTrees.forEach((t, i) => {
    assert.equal(t.id, i);
    if (t.collider?.meta) assert.equal(t.collider.meta.treeId, i);
  });
  // Todo cabe en el mapa
  for (const s of [...map.vehicleSpawns, ...map.lootSpawns]) assert.ok(Math.abs(s.x) < map.worldHalf && Math.abs(s.z) < map.worldHalf);
});

test('Malecón Sur: los caños serpentean tierra adentro y entre ellos hay una zona industrial con bodegas a las que se entra', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_sur');
  const profile = map.maleconData.roadProfile;
  const at = (cx, off) => L.corridorToWorldXZ(cx, L.sampleRoadProfileCz(profile, cx) + off);
  const solidAt = (x, z, y = 1) =>
    map.colliders.queryNear(x, z, 0.05).filter((c) => c.enabled !== false && c.minY < y && c.maxY > y && (c.type === 'cylinder' ? Math.hypot(x - c.x, z - c.z) <= c.r : x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ));

  // El cauce no es recto: bajo el puente sigue en su sitio y tierra adentro se corre; ahí hay agua y no donde iba recto
  for (const c of L.SOUTH_CANALS) {
    assert.equal(L.southCanalCenterCx(c, 10), c.cx, `${c.id}: recto bajo el puente`);
    const off = 220;
    const center = L.southCanalCenterCx(c, off);
    assert.ok(Math.abs(center - c.cx) > 20, `${c.id}: se corre tierra adentro`);
    const [x1, z1] = at(center, off);
    const [x2, z2] = at(c.cx, off);
    assert.equal(map.isInWater(x1, -1.5, z1), true, `${c.id}: agua en su cauce`);
    assert.equal(map.isInWater(x2, -1.5, z2), false, `${c.id}: tierra donde iba recto`);
  }

  // Nada de la zona industrial cae en el agua
  const ind = L.southIndustrialColliders(profile);
  for (const p of [...ind.posts, ...ind.cylinders]) {
    const [cx, cz] = L.worldToCorridorXZ(p.x, p.z);
    assert.equal(L.southCanalInland(cx, cz - L.sampleRoadProfileCz(profile, cx), 1), null, 'lejos de las orillas');
  }

  // Bodegas: pared sólida, se entra por el portón y por dentro se camina (salvo estanterías y cargas)
  for (const w of L.SOUTH_INDUSTRIAL.warehouses) {
    const Lw = w.cx1 - w.cx0;
    const D = w.off1 - w.off0;
    const piece = L.warehouseWallPieces(w)[0];
    const [wx, wz] = L.southRectPoint(profile, w, (piece.u0 + piece.u1) / 2, (piece.v0 + piece.v1) / 2);
    assert.ok(solidAt(wx, wz).length > 0, `${w.id}: pared sólida`);
    const gate = w.doors[0];
    const along = gate.side === 'off0' || gate.side === 'off1';
    const t = gate.at * (along ? Lw : D);
    const edge = { off0: [t, 0], off1: [t, D], cx0: [0, t], cx1: [Lw, t] }[gate.side];
    for (const inward of [-1.5, 0, 1.5]) {
      const n = { off0: [0, 1], off1: [0, -1], cx0: [1, 0], cx1: [-1, 0] }[gate.side];
      const [x, z] = L.southRectPoint(profile, w, edge[0] + n[0] * inward, edge[1] + n[1] * inward);
      assert.deepEqual(solidAt(x, z), [], `${w.id}: portón abierto`);
    }
    const loot = L.southIndustrialLoot(profile).filter((p) => {
      const [cx, cz] = L.worldToCorridorXZ(p.x, p.z);
      const o = cz - L.southRectRefCz(profile, w);
      return cx > w.cx0 && cx < w.cx1 && o > w.off0 && o < w.off1;
    });
    assert.equal(loot.length, 2, `${w.id}: botín adentro`);
    for (const p of loot) {
      assert.deepEqual(solidAt(p.x, p.z), [], `${w.id}: botín alcanzable`);
      assert.equal(map.isInWater(p.x, -1.5, p.z), false);
    }
  }
  // La entrada desde la avenida está abierta (sin cerca) y los vehículos no aparecen dentro de nada
  const g = L.SOUTH_INDUSTRIAL.gate;
  assert.deepEqual(solidAt(...at((g.cx0 + g.cx1) / 2, L.SOUTH_BANDS.westWalkOuter)), [], 'entrada sin cerca');
  for (const v of map.vehicleSpawns) assert.deepEqual(solidAt(v.x, v.z), [], 'vehículo libre');
});

test('Gran Malecón unido: los tres brazos llegan con agua al límite del mapa, con orillas irregulares y sin nada sólido adentro', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const U = await import('../shared/map/maleconUnified.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const at = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  const wet = (cx, cz) => {
    const [x, z] = at(cx, cz);
    return map.isInWater(x, map.waterLevel - 0.3, z);
  };
  // Cruzando el mapa de lado a lado a la altura del límite (y a medio camino) se pasa por el agua de los tres brazos
  for (const cz of [U.UNIFIED_CITY_LIMIT_CZ - 1, 330]) {
    const runs = [];
    for (let cx = 250; cx < 830; cx += 1) if (wet(cx, cz) && !wet(cx - 1, cz)) runs.push(cx);
    assert.equal(runs.length, 3, `cz ${cz}: tres brazos (${runs})`);
  }
  // Orillas: ninguna recta; entre un punto y el siguiente el ancho cambia, sin cerrarse
  for (const c of [...L.SOUTH_CANALS, ...L.SOUTH_CANAL_BRANCHES]) {
    for (const side of [0, 1]) {
      let turns = 0;
      let last = 0;
      for (let off = 320; off <= 420; off += 4) {
        const d = L.southCanalBanks(c, off)[side] - 2 * L.southCanalBanks(c, off + 4)[side] + L.southCanalBanks(c, off + 8)[side];
        if (Math.sign(d) !== last) turns++;
        last = Math.sign(d);
      }
      assert.ok(turns >= 4, `${c.id}: orilla ${side} irregular (${turns})`);
    }
    for (let off = c.id === 'campina_norte' ? 310 : 12; off <= 430; off += 2) assert.ok(L.southCanalHalfWidth(c, off) > c.halfWater * 0.7, `${c.id}: no se cierra en ${off}`);
  }
  // Tierra adentro no hay piso suelto ni choques dentro del agua
  for (const c of map.colliders.allColliders) {
    if (c.enabled === false || c.tag === 'map_limit' || c.tag === 'bridge_deck') continue;
    const x = c.type === 'cylinder' ? c.x : (c.minX + c.maxX) / 2;
    const z = c.type === 'cylinder' ? c.z : (c.minZ + c.maxZ) / 2;
    const cx = (x + z) * Math.SQRT1_2;
    const cz = (-x + z) * Math.SQRT1_2;
    if (cx > 250 && cz > 40) assert.equal(wet(cx, cz), false, `${c.tag} en el agua (${cx.toFixed(0)}, ${cz.toFixed(0)})`);
  }
});

test('Malecón Sur: brazo de la Campiña, tierra nueva al sur de la Aleta con bosque, vías y parqueadero', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_sur');
  const profile = map.maleconData.roadProfile;
  const at = (cx, off) => L.corridorToWorldXZ(cx, L.sampleRoadProfileCz(profile, cx) + off);
  const solidAt = (x, z, y = 1) =>
    map.colliders.queryNear(x, z, 0.05).filter((c) => c.enabled !== false && c.minY < y && c.maxY > y && (c.type === 'cylinder' ? Math.hypot(x - c.x, z - c.z) <= c.r : x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ));

  // El Caño La Campiña se abre en dos al fondo: el brazo sube hacia la Calle 72
  const br = L.SOUTH_CANAL_BRANCHES[0];
  const fork = L.southBranchFork(br);
  assert.ok(fork.off1 < fork.off2 && fork.off2 < L.SOUTH_CANAL_WEST_END);
  const [wx, wz] = at(L.southCanalCenterCx(br, 300), 300);
  assert.equal(map.isInWater(wx, -1.5, wz), true, 'agua en el brazo');
  assert.ok(L.southCanalCenterCx(br, 300) > L.southCanalCenterCx(L.SOUTH_CANALS[0], 300) + 40, 'el brazo sube');

  // Orillas reales del lado río: césped entre los dos puentes, la franja al sur del levadizo con la vía y el parche del
  // fondo son tierra; entre la franja y el parche corre el río
  for (const [cx, off] of [[0, -150], [-60, -200], [40, -60], [-300, -100], [-220, -90], [-250, -260], [-180, -250]]) {
    const [x, z] = at(cx, off);
    assert.equal(map.isInWater(x, -1.0, z), false, `tierra en ${cx}, ${off}`);
  }
  for (const [cx, off] of [[-262, -170], [-300, -175], [-200, -160], [-120, -100], [70, -60]]) {
    const [x, z] = at(cx, off);
    assert.equal(map.isInWater(x, -1.0, z), true, `río en ${cx}, ${off}`);
  }
  // Césped entre los puentes: franjas de árboles junto a la tierra fértil y las orillas, el centro de pasto abierto;
  // por la orilla norte entra el río en una ensenada
  const fur = L.southPromenadeFurniture(profile);
  const onLawn = fur.lotTrees.filter((t) => {
    const [cx, cz] = L.worldToCorridorXZ(t.x, t.z);
    return L.southShorePatchAt(cx, cz - L.sampleRoadProfileCz(profile, cx));
  });
  assert.ok(onLawn.length >= 60, `árboles en las franjas del césped: ${onLawn.length}`);
  const center = L.corridorToWorldXZ(-10, L.sampleRoadProfileCz(profile, -10) - 165);
  assert.ok(onLawn.filter((t) => Math.hypot(t.x - center[0], t.z - center[1]) < 18).length <= 1, 'centro de pasto abierto');
  const [cvx, cvz] = at(30, -118);
  assert.equal(map.isInWater(cvx, -1.0, cvz), true, 'ensenada del río');
  for (const t of fur.lotTrees) assert.equal(map.isInWater(t.x, -1.0, t.z), false, 'ningún árbol en el agua');
  // Hileras de árboles muy juntos (copas tocándose) con paso entre los troncos
  const row = fur.lotTrees.filter((t) => t.scale >= 3.2);
  const gap = Math.min(...row.slice(1, 40).map((t) => Math.hypot(t.x - row[0].x, t.z - row[0].z)));
  assert.ok(gap < row[0].scale * 2 + 0.5 && gap > 2 * L.SOUTH_FURNITURE_SIZE.lotTreeRadius + 1, 'árboles juntos con paso entre troncos');
  // Sin baranda donde hay tierra más allá del malecón
  assert.equal(L.southRiverRailAt(0), false);
  assert.equal(L.southRiverRailAt(507), true);

  // Vías: la del parqueadero sale de la rotonda; la del lado río entra en curva a la avenida antes del puente (no a la
  // rotonda). Se recorren sin chocar y en tierra
  const E = L.SOUTH_END_ROADS;
  const bat = L.SOUTH_CANALS.find((c) => c.bascule);
  const rEnd = E.riverRoad[E.riverRoad.length - 1];
  assert.ok(rEnd[0] < bat.cx - bat.deckHalf && rEnd[0] > L.ALETA.cx + L.ALETA.walkOuterR, 'empalme entre la rotonda y el puente');
  const [p0cx, p0off] = E.parkingRoad[0];
  assert.ok(Math.abs(L.aletaDistance(profile, p0cx, L.sampleRoadProfileCz(profile, p0cx) + p0off) - L.ALETA.walkOuterR) < 3, 'sale de la rotonda');
  for (const pts of [E.riverRoad, E.parkingRoad]) {
    for (const [cx, off] of pts) {
      const [x, z] = at(cx, off);
      assert.deepEqual(solidAt(x, z).map((c) => c.tag), [], `vía libre en ${cx}`);
      assert.equal(map.isInWater(x, -1.0, z), false, `vía en tierra en ${cx}`);
    }
  }
  assert.ok(E.parking.stalls === 12, '12 puestos por lado');
  const parked = map.vehicleSpawns.filter((v) => {
    const [cx] = L.worldToCorridorXZ(v.x, v.z);
    return cx < E.parking.cx1 && cx > E.parking.cx0;
  });
  assert.equal(parked.length, 2, 'carros en el parqueadero');
});

test('Malecón Sur: plaza entre la Campiña y la Calle 72, y las dos salidas de la rotonda hacia la ciudad', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_sur');
  const profile = map.maleconData.roadProfile;
  const at = (cx, off) => L.corridorToWorldXZ(cx, L.sampleRoadProfileCz(profile, cx) + off);
  const solidAt = (x, z, y = 1) =>
    map.colliders.queryNear(x, z, 0.05).filter((c) => c.enabled !== false && c.minY < y && c.maxY > y && (c.type === 'cylinder' ? Math.hypot(x - c.x, z - c.z) <= c.r : x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ));
  // Plaza entre la Campiña y la Calle 72: tierra ganada al río, con baranda en la orilla nueva; las piezas traídas del
  // Central (skatepark, Shakira, canchas y juegos), los 4 locales con mesas afuera y el parquecito con bancas
  const P = L.SOUTH_PLAZA;
  for (const m of P.moved) {
    const [x, z] = at(m.to[0], m.to[1] + m.half[1] * 0.5);
    assert.equal(map.isInWater(x, -1.0, z), false, `${m.id} en tierra`);
  }
  assert.ok(map.landmarks.some((l) => /Shakira/.test(l.name)) && map.landmarks.some((l) => /Skatepark/.test(l.name)));
  const central = generateMap(DEFAULT_MAP_SEED, 'malecon_central');
  assert.ok(!central.landmarks.some((l) => /Shakira|Skatepark/i.test(l.name)), 'ya no están en el Central');
  assert.ok(!central.maleconDestructibles.some((d) => /skatepark|shakira|soccer|volleyball|playground/i.test(d.name)));
  const sh = P.moved.find((m) => m.id === 'shakira');
  assert.ok(solidAt(...at(sh.to[0], sh.to[1])).length > 0, 'pedestal de la estatua');
  // Locales: se entra por la puerta del mostrador, adentro se camina; la pared del fondo choca
  for (const k of P.kiosks) {
    const r = { cx0: k.cx0, cx1: k.cx1, off0: P.kioskOff[0], off1: P.kioskOff[1] };
    const Lk = k.cx1 - k.cx0;
    const D = P.kioskOff[1] - P.kioskOff[0];
    assert.deepEqual(solidAt(...L.southRectPoint(profile, r, Lk - 0.8, D)), [], `${k.id}: puerta`);
    assert.deepEqual(solidAt(...L.southRectPoint(profile, r, Lk / 2, D / 2)), [], `${k.id}: adentro`);
    assert.ok(solidAt(...L.southRectPoint(profile, r, Lk / 2, 0)).length > 0, `${k.id}: pared del fondo`);
  }
  // Las construcciones van una detrás de otra hacia el norte, desde cerca de la Calle 72 (no hacia el río)
  const order = [...P.moved].sort((m1, m2) => m1.to[0] - m2.to[0]);
  assert.ok(P.kiosks[0].cx0 < L.CALLE72_CENTER_CX && order[0].to[0] > P.kiosks[P.kiosks.length - 1].cx1, 'locales primero, desde antes de la Calle 72');
  for (let i = 1; i < order.length; i++) assert.ok(order[i].to[0] - order[i].half[0] >= order[i - 1].to[0] + order[i - 1].half[0], 'una detrás de otra');
  for (const m of P.moved) assert.ok(m.to[1] + m.half[1] > -38 && m.to[1] - m.half[1] > -70, `${m.id} junto al malecón`);
  // Baranda en la orilla frente a las construcciones y río más allá
  const [bx, bz] = at(420, -80 + 1.2);
  assert.ok(map.colliders.queryNear(bx, bz, 0.6).some((c) => c.tag === 'railing'), 'baranda de la orilla de la plaza');
  const [wx, wz] = at(420, -90);
  assert.equal(map.isInWater(wx, -1.0, wz), true);
  // Entre la Campiña y las construcciones: bosque de árboles muy juntos hasta la orilla irregular, sin construcciones
  const forest = L.southPromenadeFurniture(profile).lotTrees.filter((t) => {
    const [cx, cz] = L.worldToCorridorXZ(t.x, t.z);
    return cx > 104 && cx < L.SOUTH_SHORE.forestTo && cz - L.sampleRoadProfileCz(profile, cx) < -30;
  });
  assert.ok(forest.length > 150, `bosque: ${forest.length} árboles`);
  for (let cx = 106; cx <= L.SOUTH_SHORE.forestTo; cx += 8) assert.equal(L.southPlazaBlocked(cx, -60, 0), false);
  // Cabaña en el bosque: se entra por la puerta del lado de la avenida; el caminito llega a la avenida
  const cb = P.cabin;
  const cr = { cx0: cb.cx0, cx1: cb.cx1, off0: cb.off0, off1: cb.off1 };
  const cL = cb.cx1 - cb.cx0;
  const cD = cb.off1 - cb.off0;
  assert.deepEqual(solidAt(...L.southRectPoint(profile, cr, cL / 2, cD)), [], 'puerta de la cabaña');
  assert.deepEqual(solidAt(...L.southRectPoint(profile, cr, cL / 2, cD / 2)), [], 'adentro de la cabaña');
  assert.ok(solidAt(...L.southRectPoint(profile, cr, cL / 2, 0)).length > 0, 'pared de la cabaña');
  assert.ok(P.cabinPath[0][1] > -L.SOUTH_BANDS.roadHalf - 2, 'el camino llega a la avenida');
  for (const [cx, off] of P.cabinPath) assert.deepEqual(solidAt(...at(cx, off)), [], 'camino libre');
  // Salidas de la rotonda: arrancan en el anillo, llegan al borde del mapa (hacia la ciudad), libres y en tierra
  const E = L.SOUTH_END_ROADS;
  assert.equal(E.cityExits.length, 2);
  for (const exit of E.cityExits) {
    const [c0, o0] = exit[0];
    assert.ok(Math.abs(L.aletaDistance(profile, c0, L.sampleRoadProfileCz(profile, c0) + o0) - L.ALETA.walkOuterR) < 3, 'sale del anillo');
    assert.ok(exit[exit.length - 1][0] <= -334, 'llega al borde del mapa');
    for (const [cx, off] of exit) {
      const [x, z] = at(cx, off);
      assert.deepEqual(solidAt(x, z).map((c) => c.tag), [], `salida libre en ${cx}`);
      assert.equal(map.isInWater(x, -1.0, z), false);
    }
  }
  // Árboles y arbustos entre las dos salidas
  const fur = L.southPromenadeFurniture(profile);
  const between = fur.lotTrees.filter((t) => {
    const [cx, cz] = L.worldToCorridorXZ(t.x, t.z);
    const off = cz - L.sampleRoadProfileCz(profile, cx);
    return Math.hypot(cx + 292, off - 36) < 16;
  });
  assert.ok(between.some((t) => t.scale < 1.6) && between.some((t) => t.scale >= 3), 'árboles con arbustos');
});

test('Malecón Sur: lado ciudad entre la Calle 69 y la 72 (construcción, bodegas, oficinas, contenedores y parque)', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_sur');
  const profile = map.maleconData.roadProfile;
  const at = (cx, off) => L.corridorToWorldXZ(cx, L.sampleRoadProfileCz(profile, cx) + off);
  const solidAt = (x, z, y = 1) =>
    map.colliders.queryNear(x, z, 0.05).filter((c) => c.enabled !== false && c.minY < y && c.maxY > y && (c.type === 'cylinder' ? Math.hypot(x - c.x, z - c.z) <= c.r : x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ));
  const C = L.SOUTH_CITY;
  // La Calle 72 subió junto al Sector Norte y la Calle 69 quedó donde estaba; las dos se recorren sin chocar
  assert.ok(L.CALLE72_CENTER_CX > C.park.poly[0][0], 'la Calle 72 está al norte del parque');
  for (let off = 12; off <= 380; off += 8) assert.deepEqual(solidAt(...at(C.calle69.cx, off)), [], `Calle 69 libre en ${off}`);
  // Construcción: la cerca de zinc choca, el portón hacia la Calle 69 está abierto
  const K = C.construction;
  assert.ok(solidAt(...at((K.cx0 + K.cx1) / 2, K.off0)).length > 0, 'cerca de zinc');
  assert.deepEqual(solidAt(...at(K.cx0, (K.gate.off0 + K.gate.off1) / 2)), [], 'portón de la construcción');
  // Muro entre oficinas y contenedores
  assert.ok(solidAt(...at((C.wall.cx0 + C.wall.cx1) / 2, C.wall.off)).length > 0, 'muro');
  // Patio de contenedores: portón grande abierto y el camino de las mulas libre
  const Y = C.containers;
  for (let cx = Y.cx0 - 1; cx <= Y.cx1 - 3; cx += 4) assert.deepEqual(solidAt(...at(cx, (Y.path.off0 + Y.path.off1) / 2)), [], `camino de las mulas en ${cx}`);
  assert.ok(L.southContainerSlots().length > 20, 'muchos contenedores');
  // Parque de diversiones: entrada abierta por la avenida, atracciones con colisión
  const pk = C.park;
  assert.deepEqual(solidAt(...at((pk.entrance.cx0 + pk.entrance.cx1) / 2, 14)), [], 'entrada del parque');
  assert.ok(solidAt(...at(pk.swings.cx, pk.swings.off), 5).length > 0, 'torre de las sillas voladoras');
  const [p0] = L.southCoasterPath(pk.coasterMed, 48);
  assert.ok(map.colliders.queryNear(...at(p0[0], p0[1]), 0.5).some((c) => c.type === 'cylinder'), 'soporte de la montaña rusa');
  // Bodegas y oficinas nuevas: enterables (mismo sistema) y en tierra
  for (const id of ['bodega_4', 'bodega_8', 'oficina_1', 'oficina_2']) {
    const w = L.SOUTH_INDUSTRIAL.warehouses.find((b) => b.id === id);
    assert.ok(w, id);
    const [x, z] = L.southRectPoint(profile, w, (w.cx1 - w.cx0) / 2, (w.off1 - w.off0) / 2);
    assert.deepEqual(solidAt(x, z), [], `${id}: adentro se camina`);
  }
});

test('Gran Malecón unido: la urbanización del Norte corrida tierra adentro, con árboles y la malla junto a la avenida', async () => {
  const U = await import('../shared/map/maleconUnified.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const north = U.UNIFIED_SEGMENTS.find((s) => s.key === 'north');
  const toCorr = (x, z) => [(x + z) * Math.SQRT1_2, (-x + z) * Math.SQRT1_2];
  const roadCz = MALECON_DATA.sectors.north.roadProfile[0][1] + north.shift[1];
  // Los 7 edificios del modelo ya no están: los reemplazan 7 bodegas de formas distintas, a más de 370 m de la avenida
  assert.equal(map.maleconDestructibles.filter((d) => d.sector === 'north' && /commercial|warehouse/.test(d.name)).length, 0);
  const labeled = U.NORTH_WAREHOUSES.filter((w) => w.label);
  assert.equal(labeled.length, 7);
  const sizes = new Set(labeled.map((w) => (w.cx1 - w.cx0) * (w.off1 - w.off0)));
  assert.equal(sizes.size, 7, 'tamaños distintos');
  assert.ok(U.NORTH_WAREHOUSES.length > 7, 'algunas en L, T o U');
  for (const w of U.NORTH_WAREHOUSES) assert.ok(w.off0 + north.shift[1] - roadCz > 330, `${w.id} en la línea roja`);
  // Se puede entrar: el centro de la puerta de N3 está libre y su pared de al lado no
  const n3 = U.NORTH_WAREHOUSES.find((w) => w.id === 'norte_3');
  const doorCx = U.segmentToGlobalCx(north, (n3.cx0 + n3.cx1) / 2);
  const wallCx = U.segmentToGlobalCx(north, n3.cx0 + 3);
  const frontCz = n3.off0 + north.shift[1];
  const at0 = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  const hits = (cx, cz) => {
    const [x, z] = at0(cx, cz);
    return map.colliders.queryNear(x, z, 0.5).filter((c) => c.enabled !== false && c.type === 'box' && x > c.minX - 0.5 && x < c.maxX + 0.5 && z > c.minZ - 0.5 && z < c.maxZ + 0.5);
  };
  assert.ok(!hits(doorCx, frontCz).some((c) => c.maxY > 1.5 && c.minY < 1), 'puerta abierta');
  assert.ok(hits(wallCx, frontCz).some((c) => c.maxY > 5), 'pared');
  // Botín dentro de las bodegas
  assert.ok(map.lootSpawns.filter((p) => toCorr(p.x, p.z)[1] - roadCz > 330).length >= 14);
  // Franja junto a la avenida: árboles (con colisión) y la malla, con pasos peatonales
  const edge = U.northEdgeLayout();
  assert.ok(edge.trees.length > 200 && edge.fence.length > 80);
  const at = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  const fenceGcx = U.segmentToGlobalCx(north, 20);
  const fenceCz = U.NORTH_URBAN.fenceCz + north.shift[1];
  assert.ok(map.colliders.queryNear(...at(fenceGcx, fenceCz), 0.4).some((c) => c.enabled !== false && c.maxY > 1.5), 'malla');
  const gateGcx = U.segmentToGlobalCx(north, U.NORTH_URBAN.gates[0]);
  assert.ok(!map.colliders.queryNear(...at(gateGcx, fenceCz), 0.3).some((c) => c.enabled !== false && c.maxY > 1.5 && c.minY < 1), 'paso peatonal');
  // La calle de atrás del Central empalma con la del Norte, y la entrada del Central va de la avenida al fondo
  const back = U.UNIFIED_ROAD_LINKS[0].points;
  assert.ok(back[0][1] > 290 && back[back.length - 1][1] > 290);
  const entry = U.UNIFIED_ROAD_LINKS[1].points;
  assert.ok(entry[0][1] < 0 && entry[entry.length - 1][1] > 290);
});

test('Gran Malecón unido: la zona segura arranca por fuera de todo el mapa y sus centros quedan sobre el malecón', () => {
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const s = map.stormStart;
  assert.ok(s && s.radius > 700);
  // Las 4 esquinas del mapa (extremos del malecón, del río a la ciudad) quedan dentro del círculo inicial
  for (const [cx, cz] of [[-699, -90], [-699, 200], [838, -90], [838, 200]]) {
    const [x, z] = [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
    assert.ok(Math.hypot(x - s.x, z - s.z) < s.radius, `esquina ${cx},${cz}`);
  }
  // Un centro propuesto lejos (sobre el río o fuera) se trae al malecón
  const c = map.clampStormCenter(2000, -2000, 200);
  const ccz = (-c.x + c.z) * Math.SQRT1_2;
  const ccx = (c.x + c.z) * Math.SQRT1_2;
  assert.ok(ccz >= -40.01 && ccz <= 160.01 && ccx >= -699 + 199 && ccx <= 838 - 199);
});

test('Gran Malecón unido: del lado ciudad no se puede pasar del límite (los edificios del fondo son solo decorado)', async () => {
  const U = await import('../shared/map/maleconUnified.js');
  const { resolveSlidingHorizontal } = await import('../shared/physics/collision.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const at = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  // Detrás de las bodegas del Norte, en el Central y en el Sur: alguien que camina hacia la ciudad se queda antes del límite
  for (const cx of [-600, -250, 200, 700]) {
    let [x, z] = at(cx, U.UNIFIED_CITY_LIMIT_CZ - 6);
    for (let i = 0; i < 40; i++) {
      const p = resolveSlidingHorizontal(map, x - 0.25 * Math.SQRT1_2, 0.5, z + 0.25 * Math.SQRT1_2, 0.4, 1.8);
      x = p.x;
      z = p.z;
    }
    assert.ok((-x + z) * Math.SQRT1_2 < U.UNIFIED_CITY_LIMIT_CZ, `cx ${cx}`);
  }
  // Las bodegas del Norte quedan del lado de adentro
  const north = U.UNIFIED_SEGMENTS.find((s) => s.key === 'north');
  for (const w of U.NORTH_WAREHOUSES) assert.ok(w.off1 + north.shift[1] < U.UNIFIED_CITY_LIMIT_CZ - 10, w.id);
});

test('Gran Malecón unido: el helicóptero tampoco pasa del límite del lado ciudad', async () => {
  const U = await import('../shared/map/maleconUnified.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const p = map.limitPosition(...[(0 - 600) * Math.SQRT1_2, (0 + 600) * Math.SQRT1_2], 2);
  assert.ok(Math.abs((-p.x + p.z) * Math.SQRT1_2 - (U.UNIFIED_CITY_LIMIT_CZ - 2)) < 1e-6);
  assert.ok(Math.abs((p.x + p.z) * Math.SQRT1_2) < 1e-6, 'sin moverse a lo largo del malecón');
});

test('Gran Malecón unido: comercios y bodegas del Central al fondo; extremos cerrados con pared y choques', async () => {
  const U = await import('../shared/map/maleconUnified.js');
  const { resolveSlidingHorizontal } = await import('../shared/physics/collision.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const toCorr = (x, z) => [(x + z) * Math.SQRT1_2, (-x + z) * Math.SQRT1_2];
  const at = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  const shops = map.maleconDestructibles.filter((d) => d.sector === 'central' && /commercial|warehouse/.test(d.name));
  assert.ok(shops.length >= 4);
  for (const d of shops) {
    const cz = toCorr(d.pivot[0], d.pivot[2])[1];
    assert.ok(cz > 300 && cz < U.UNIFIED_CITY_LIMIT_CZ - 5, `${d.name} al fondo (${cz.toFixed(0)})`);
  }
  // En los dos extremos no se sale caminando (ni por la avenida ni por el agua)
  const B = U.unifiedBounds();
  for (const [cx, dir] of [[B.cx0, -1], [B.cx1, 1]]) {
    for (const cz of [10, 120, 250]) {
      let [x, z] = at(cx - dir * 3, cz);
      for (let i = 0; i < 40; i++) {
        const p = resolveSlidingHorizontal(map, x + dir * 0.25 * Math.SQRT1_2, 0.5, z + dir * 0.25 * Math.SQRT1_2, 0.4, 1.8);
        x = p.x;
        z = p.z;
      }
      const ccx = toCorr(x, z)[0];
      assert.ok(dir < 0 ? ccx > B.cx0 : ccx < B.cx1, `extremo ${cx} en cz ${cz}`);
    }
  }
  // Choques: un avión en el extremo del Central y carros en cada vía cortada, con colisión
  const wrecks = U.roadblockLayout();
  assert.ok(wrecks.some((w) => w.model === 'ac130'));
  assert.ok(wrecks.filter((w) => w.model !== 'ac130').length >= 12);
  const w0 = wrecks.find((w) => w.model !== 'ac130');
  assert.ok(map.colliders.queryNear(...at(w0.cx, w0.cz), 1).some((c) => c.enabled !== false && c.maxY > 1.2 && c.maxY < 3));
  // El helicóptero tampoco pasa de los extremos
  const p = map.limitPosition(...at(B.cx1 + 200, 0), 2);
  assert.ok(Math.abs(toCorr(p.x, p.z)[0] - (B.cx1 - 2)) < 1e-6);
  assert.ok(map.maleconData.boundary && map.maleconData.boundary.riverCz.length === 2);
});

test('Gran Malecón unido: en la avenida, del lado del río los carros suben (hacia el Central) y del lado ciudad bajan', async () => {
  const U = await import('../shared/map/maleconUnified.js');
  const { MALECON_DATA } = await import('../shared/map/maleconData.data.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  let checked = 0;
  for (const v of map.vehicleSpawns) {
    const cx = (v.x + v.z) * Math.SQRT1_2;
    const cz = (-v.x + v.z) * Math.SQRT1_2;
    const along = (Math.sin(v.heading) + Math.cos(v.heading)) * Math.SQRT1_2;
    if (Math.abs(along) < 0.9) continue; // parqueados de lado
    // Centro de la avenida en ese cx (perfil del sector, en el marco unido)
    const seg = U.UNIFIED_SEGMENTS[U.segmentIndexAtCx(cx)];
    const prof = MALECON_DATA.sectors[seg.key].roadProfile;
    const lcx = U.segmentToLocalCx(seg, cx);
    let pc = prof[0][1];
    for (let i = 0; i < prof.length - 1; i++) {
      if (lcx >= prof[i][0] && lcx <= prof[i + 1][0]) pc = prof[i][1] + ((prof[i + 1][1] - prof[i][1]) * (lcx - prof[i][0])) / (prof[i + 1][0] - prof[i][0]);
    }
    const center = pc + seg.shift[1];
    if (Math.abs(cz - center) < 1) continue;
    checked++;
    assert.equal(Math.sign(along), cz < center ? -1 : 1, `${v.type} en cx ${cx.toFixed(0)}`);
  }
  assert.ok(checked >= 25);
});

test('Gran Malecón unido: los rayos (cámara, disparos, visión) no chocan con el borde del Cocora (±317) dentro del mapa', async () => {
  const { raycastVoxels } = await import('../shared/physics/raycast.js');
  const { WORLD_HALF } = await import('../shared/config.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  // Sobre la avenida, cruzando x = WORLD_HALF del Cocora (aire libre a 6 m de altura)
  const at = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  const [x, z] = at(420, -25);
  assert.ok(x > WORLD_HALF - 8 && x < WORLD_HALF);
  const hit = raycastVoxels(map, { x, y: 6, z }, { x: 1, y: 0, z: 0 }, 6);
  assert.ok(!hit.hit, 'el rayo pasa la línea del borde del Cocora');
});

test('Gran Malecón unido: nadando se sale del río trepando el muro, de los caños, y se avanza aunque la corriente arrastre', async () => {
  const { stepPlayer, createPlayerKinematicState } = await import('../shared/physics/playerController.js');
  const { SIM_DT, PLAYER_STATE } = await import('../shared/config.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const at = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  const corr = (s) => [(s.x + s.z) * Math.SQRT1_2, (-s.x + s.z) * Math.SQRT1_2];
  const swimmer = (cx, cz) => {
    const [x, z] = at(cx, cz);
    return createPlayerKinematicState({ x, y: map.waterLevel - 1.36, z, state: PLAYER_STATE.GROUND, isSwimming: true, onGround: true });
  };
  // Corriente: suave en la orilla, fuerte en el canal principal, un hilo en los caños
  const f = { x: 0, z: 0 };
  const edge = map.getRiverEdgeCz(-300);
  map.getWaterFlowAt(...at(-300, edge - 2), f);
  const nearBank = Math.hypot(f.x, f.z);
  map.getWaterFlowAt(...at(-300, edge - 90), f);
  const mid = Math.hypot(f.x, f.z);
  assert.ok(nearBank < 1.2 && mid > 3, `orilla ${nearBank.toFixed(2)} centro ${mid.toFixed(2)}`);

  // 1. Junto al malecón: nadando hacia él (hacia +cz), sale trepando
  {
    const s = swimmer(-300, edge - 4);
    const dir = at(0, 1).map((v) => v); // +cz del corredor en el mundo
    const n = Math.hypot(dir[0], dir[1]);
    for (let i = 0; i < 6 / SIM_DT && s.isSwimming !== false; i++) {
      stepPlayer(s, { moveX: dir[0] / n, moveZ: dir[1] / n, yaw: Math.atan2(dir[0], dir[1]), pitch: 0, buttons: 0 }, SIM_DT, map);
    }
    assert.equal(s.isSwimming, false, 'sale del río');
    // La trepada es animada: sube por encima del muro de la orilla (nunca a través) y cae en el andén, del otro lado
    let topY = s.y;
    for (let i = 0; i < 2 / SIM_DT && s.isVaulting; i++) {
      stepPlayer(s, { moveX: 0, moveZ: 0, yaw: Math.atan2(dir[0], dir[1]), pitch: 0, buttons: 0 }, SIM_DT, map);
      topY = Math.max(topY, s.y);
    }
    assert.equal(s.isVaulting, false, 'termina la trepada');
    assert.ok(s.y > map.waterLevel + 1, 'quedó arriba, en el malecón');
    const [, cz] = corr(s);
    const wall = map.colliders.queryNear(s.x, s.z, 2).filter((c) => c.meta?.riverWall);
    assert.ok(wall.length > 0, 'hay muro en la orilla');
    assert.ok(cz > Math.min(...wall.map((c) => corr(c)[1])), 'del lado de tierra del muro');
    assert.ok(topY > Math.max(...wall.map((c) => c.maxY)), 'pasó por encima del muro');
  }
  // 2. En el centro del río la corriente arrastra, pero nadando de lado se avanza hacia la orilla
  {
    const s = swimmer(-300, edge - 60);
    const dir = at(0, 1);
    const n = Math.hypot(dir[0], dir[1]);
    const cz0 = corr(s)[1];
    for (let i = 0; i < 4 / SIM_DT; i++) {
      stepPlayer(s, { moveX: dir[0] / n, moveZ: dir[1] / n, yaw: Math.atan2(dir[0], dir[1]), pitch: 0, buttons: 0 }, SIM_DT, map);
    }
    assert.ok(corr(s)[1] - cz0 > 7, 'avanza hacia la orilla aunque lo arrastre');
  }
  // 3. En el caño de la Campiña (tierra adentro): nadando hacia una orilla se sale
  {
    let start = null;
    for (let cx = 410; cx <= 445 && !start; cx += 1) {
      const [x, z] = at(cx, 30);
      if (map.isInWater(x, map.waterLevel - 0.5, z)) start = cx;
    }
    assert.ok(start !== null, 'hay caño en cz 30');
    const s = swimmer(start + 12, 30);
    const dir = at(-1, 0);
    const n = Math.hypot(dir[0], dir[1]);
    for (let i = 0; i < 14 / SIM_DT && s.isSwimming !== false; i++) {
      stepPlayer(s, { moveX: dir[0] / n, moveZ: dir[1] / n, yaw: Math.atan2(dir[0], dir[1]), pitch: 0, buttons: 0 }, SIM_DT, map);
    }
    assert.equal(s.isSwimming, false, 'sale del caño');
  }
});

test('Gran Malecón: palmas y mangles en zigzag (no en fila recta), con la colisión donde se dibujan', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const flat = [0, 0, 0, 1, 10, 0, 10, 1, 20, 0, 20, 1, 30, 0, 30, 1];
  const a = L.staggeredTreeFlat(flat);
  const b = L.staggeredTreeFlat([...flat]);
  assert.deepEqual(a, b, 'siempre igual (servidor y cliente)');
  // a lo ancho del corredor (cz) se alternan de lado
  const cz = (i) => (-a[i * 4] + a[i * 4 + 2]) * Math.SQRT1_2 - (-flat[i * 4] + flat[i * 4 + 2]) * Math.SQRT1_2;
  assert.ok(cz(0) * cz(1) < 0 && cz(1) * cz(2) < 0, 'zigzag');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_central');
  const t = map.maleconTrees.find((x) => x.kind === 'palm');
  const raw = MALECON_DATA.sectors.central.palmsFlat;
  const s = L.staggeredTreeFlat(raw);
  assert.ok(Math.abs(t.x - s[t.instIndex * 4]) < 1e-9 && Math.abs(t.z - s[t.instIndex * 4 + 2]) < 1e-9);
  assert.ok(Math.hypot(t.x - raw[t.instIndex * 4], t.z - raw[t.instIndex * 4 + 2]) > 0.3);
});

test('Gran Malecón unido: por los puentes se corre, se desliza y los carros pasan (no es «agua»)', async () => {
  const { stepPlayer, createPlayerKinematicState } = await import('../shared/physics/playerController.js');
  const { createVehicleState, stepVehicle, createVehicleEvents } = await import('../shared/physics/vehicleController.js');
  const { SIM_DT, PLAYER_STATE, PLAYER_INPUT_BUTTONS } = await import('../shared/config.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const at = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  const corr = (s) => [(s.x + s.z) * Math.SQRT1_2, (-s.x + s.z) * Math.SQRT1_2];
  // Puente de la Campiña: cx global ~427 (agua de 412 a 452), avenida en cz ~ -38; carril del lado ciudad
  const laneCz = -36;
  const dir = at(1, 0);
  const n = Math.hypot(dir[0], dir[1]);
  const yaw = Math.atan2(dir[0], dir[1]);
  // 1. Jugador corriendo de un lado al otro: va a velocidad de carrera sobre el tablero y no queda vadeando
  {
    const [x, z] = at(395, laneCz);
    const s = createPlayerKinematicState({ x, y: map.getGroundHeightAt(x, z, 2), z, state: PLAYER_STATE.GROUND, onGround: true });
    let maxSpeedOnDeck = 0;
    for (let i = 0; i < 9 / SIM_DT; i++) {
      stepPlayer(s, { moveX: dir[0] / n, moveZ: dir[1] / n, yaw, pitch: 0, buttons: PLAYER_INPUT_BUTTONS.SPRINT }, SIM_DT, map);
      const [cx] = corr(s);
      if (cx > 418 && cx < 446) maxSpeedOnDeck = Math.max(maxSpeedOnDeck, Math.hypot(s.vx, s.vz));
    }
    assert.ok(corr(s)[0] > 455, `cruzó el puente (${corr(s)[0].toFixed(0)})`);
    assert.ok(s.y > 0, 'sobre el tablero, no en el agua');
    assert.ok(maxSpeedOnDeck > 6, `corre sobre el puente (${maxSpeedOnDeck.toFixed(1)} m/s)`);
  }
  // 2. Un taxi cruza el puente con el motor prendido
  {
    const [x, z] = at(395, laneCz);
    const veh = createVehicleState('taxi_co', x, map.getGroundHeightAt(x, z, 2), z, yaw);
    const ev = createVehicleEvents();
    for (let i = 0; i < 8 / SIM_DT; i++) stepVehicle(veh, { moveX: 0, moveZ: 1, buttons: 0 }, SIM_DT, map, ev);
    assert.equal(veh.engine, true, 'el motor no se ahoga en el puente');
    assert.ok(corr(veh)[0] > 460, `el taxi cruzó (${corr(veh)[0].toFixed(0)})`);
    assert.ok(veh.y > -0.2, 'por encima del agua');
  }
});

test('Gran Malecón unido: las patas del arco de la Aleta del Tiburón no se atraviesan', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const { stepPlayer, createPlayerKinematicState } = await import('../shared/physics/playerController.js');
  const { SIM_DT, PLAYER_STATE } = await import('../shared/config.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const prof = MALECON_DATA.sectors.south.roadProfile;
  const gcx = 504 - L.ALETA.cx;
  const gcz = L.sampleRoadProfileCz(prof, L.ALETA.cx) + L.ALETA.czOff - 34;
  const at = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  const corr = (s) => [(s.x + s.z) * Math.SQRT1_2, (-s.x + s.z) * Math.SQRT1_2];
  // Desde el centro de la plaza hacia cada pata, de frente y en diagonal: nunca llega al centro de la pata
  for (const [legLz, dirs] of [[11.5, [[0, 1], [0.08, 1], [-0.08, 1]]], [-10.2, [[0, -1], [0.08, -1], [-0.08, -1]]]]) {
    for (const [dlx, dlz] of dirs) {
      const [x, z] = at(gcx, gcz);
      const s = createPlayerKinematicState({ x, y: map.getGroundHeightAt(x, z, 3), z, state: PLAYER_STATE.GROUND, onGround: true });
      const d = at(dlx, dlz);
      const n = Math.hypot(d[0], d[1]);
      // Base de la pata (lz de 8.4 a 14.5 o de -12.3 a -8.2; 3.2 m a lo largo de la vía): nunca se entra en ella
      const [lz0, lz1] = legLz > 0 ? [8.4, 14.5] : [-12.3, -8.2];
      for (let i = 0; i < 5 / SIM_DT; i++) {
        stepPlayer(s, { moveX: d[0] / n, moveZ: d[1] / n, yaw: Math.atan2(d[0], d[1]), pitch: 0, buttons: 0 }, SIM_DT, map);
        const [cx, cz] = corr(s);
        const inside = cz - gcz > lz0 + 0.4 && cz - gcz < lz1 - 0.4 && Math.abs(cx - gcx) < 1.0;
        assert.ok(!inside, `pata ${legLz} dir ${dlx},${dlz}: dentro de la pata en lx ${(cx - gcx).toFixed(1)} lz ${(cz - gcz).toFixed(1)}`);
      }
    }
  }
});

test('Gran Malecón unido: el bowl del skatepark es hundido de verdad (se baja caminando) y sus módulos se pisan', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const U = await import('../shared/map/maleconUnified.js');
  const SK = await import('../shared/map/skatepark.js');
  const { stepPlayer, createPlayerKinematicState } = await import('../shared/physics/playerController.js');
  const { SIM_DT, PLAYER_STATE } = await import('../shared/config.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const south = U.UNIFIED_SEGMENTS.find((s) => s.key === 'south');
  const piece = L.SOUTH_PLAZA.moved.find((p) => p.id === 'skatepark');
  const prof = MALECON_DATA.sectors.south.roadProfile;
  const cx = U.segmentToGlobalCx(south, piece.to[0]);
  const cz = L.sampleRoadProfileCz(prof, piece.to[0]) + piece.to[1] + south.shift[1];
  const at = (a, b) => [(a - b) * Math.SQRT1_2, (a + b) * Math.SQRT1_2];
  // El punto más hondo de la rejilla: el terreno del mapa ahí baja lo mismo
  let deep = { lx: 0, lz: 0, h: 0 };
  for (let lx = -23; lx <= 23; lx += 0.5) {
    for (let lz = -15; lz <= 15; lz += 0.5) {
      const h = SK.skateparkHeightAt(lx, lz);
      if (h !== null && h < deep.h) deep = { lx, lz, h };
    }
  }
  assert.ok(deep.h < -1.4, 'el bowl es hondo');
  const [dx, dz] = at(cx + deep.lx, cz + deep.lz);
  assert.ok(Math.abs(map.getGroundHeightAt(dx, dz, 2) - (SK.SKATEPARK_DECK_Y + deep.h)) < 0.05, 'el suelo del mapa baja al fondo del bowl');
  // Caminando desde la losa hacia el fondo, el personaje baja
  const [sx, sz] = at(cx + deep.lx, cz + deep.lz + 9);
  const s = createPlayerKinematicState({ x: sx, y: map.getGroundHeightAt(sx, sz, 2), z: sz, state: PLAYER_STATE.GROUND, onGround: true });
  const d = at(0, -1);
  const n = Math.hypot(d[0], d[1]);
  let minY = s.y;
  for (let i = 0; i < 3 / SIM_DT; i++) {
    stepPlayer(s, { moveX: d[0] / n, moveZ: d[1] / n, yaw: Math.atan2(d[0], d[1]), pitch: 0, buttons: 0 }, SIM_DT, map);
    minY = Math.min(minY, s.y);
  }
  assert.ok(minY < SK.SKATEPARK_DECK_Y - 1, `bajó al bowl (y mínima ${minY.toFixed(2)})`);
  // Un módulo elevado tiene bloque pisable
  const raised = SK.skateparkRaisedCells()[0];
  const [rx, rz] = at(cx + raised.lx, cz + raised.lz);
  assert.ok(Math.abs(map.getGroundHeightAt(rx, rz, 5) - (SK.SKATEPARK_DECK_Y + raised.top)) < 0.05, 'el módulo se pisa');
});

test('Malecón Sur: puente levadizo del modelo GLB: patas del pórtico y caseta con colisión, calzada libre', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_sur');
  const profile = map.maleconData.roadProfile;
  const at = (cx, off) => L.corridorToWorldXZ(cx, L.sampleRoadProfileCz(profile, cx) + off);
  const solidAt = (x, z, y = 1) =>
    map.colliders.queryNear(x, z, 0.05).some((c) => c.enabled !== false && c.minY < y && c.maxY > y && (c.type === 'cylinder' ? Math.hypot(x - c.x, z - c.z) <= c.r : x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ));
  const c = L.SOUTH_CANALS.find((k) => k.bascule);
  const P = L.BASCULE_PORTAL;
  const midD = (P.dcx[0] + P.dcx[1]) / 2;
  const midO = (P.off[0] + P.off[1]) / 2;
  // Las 4 patas (a ambos lados del tablero, sobre los dos estribos) chocan a la altura del cuerpo y arriba
  for (const end of [-1, 1]) {
    for (const side of [-1, 1]) {
      const [x, z] = at(c.cx + end * midD, side * midO);
      assert.ok(solidAt(x, z, 1) && solidAt(x, z, 10), `pata ${end},${side}`);
    }
  }
  // Las patas quedan fuera del pretil: la calzada y los andenes del puente siguen libres
  for (const off of [0, 6, -6, 9.8, -9]) {
    for (const d of [0, midD]) {
      const [x, z] = at(c.cx + d, off);
      assert.equal(solidAt(x, z, 1.2), false, `puente libre en ${d}, ${off}`);
    }
  }
  // La caseta del modelo (lado ciudad, junto a la bisagra) no se atraviesa
  const cab = L.basculeCabin(profile);
  assert.ok(cab.off > L.SOUTH_BANDS.westWalkOuter && cab.cx > c.cx + c.deckHalf - c.frame);
  for (const d of [-cab.hl + 0.6, 0, cab.hl - 0.6]) {
    const [x, z] = at(cab.cx + d, cab.off);
    assert.ok(solidAt(x, z, 1.5), `caseta en ${d}`);
  }
});

test('Gran Malecón unido: la baranda del río no se atraviesa (ni en los miradores), las montañas de arena se suben y no hay árboles en la zona industrial', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const U = await import('../shared/map/maleconUnified.js');
  const { stepPlayer, createPlayerKinematicState } = await import('../shared/physics/playerController.js');
  const { SIM_DT, PLAYER_STATE } = await import('../shared/config.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const at = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
  const wl = map.waterLevel;
  // Central y Norte (baranda continua con sus miradores): caminando hacia el río nunca se cae al agua
  const dir = at(0, -1);
  for (let cx = -690; cx <= -80; cx += 7) {
    let edge = null;
    for (let cz = 40; cz > -200; cz -= 0.5) {
      const [x, z] = at(cx, cz);
      if (map.isInWater(x, wl - 0.3, z)) {
        edge = cz + 0.5;
        break;
      }
    }
    if (edge === null) continue;
    const [x, z] = at(cx, edge + 6);
    const s = createPlayerKinematicState({ x, y: map.getGroundHeightAt(x, z, 3), z, state: PLAYER_STATE.GROUND, onGround: true });
    for (let i = 0; i < 3 / SIM_DT; i++) stepPlayer(s, { moveX: dir[0], moveZ: dir[1], yaw: Math.atan2(dir[0], dir[1]), pitch: 0, buttons: 0 }, SIM_DT, map);
    assert.ok(!s.isSwimming && s.y > wl + 1, `cx ${cx}: la baranda lo detiene`);
  }
  // Montañas de arena (zona industrial y construcción): se suben caminando y son arena
  const south = U.UNIFIED_SEGMENTS.find((s) => s.key === 'south');
  const M = U.segmentWorldMatrix(south);
  const sf = L.southSandField(MALECON_DATA.sectors.south.roadProfile);
  assert.ok(sf.piles.length >= 8);
  for (const p of sf.piles) {
    const x = M[0] * p.x + M[2] * p.z + M[3];
    const z = M[8] * p.x + M[10] * p.z + M[11];
    const s = createPlayerKinematicState({ x: x + p.r + 2, y: map.getGroundHeightAt(x + p.r + 2, z, 3), z, state: PLAYER_STATE.GROUND, onGround: true });
    let top = s.y;
    for (let i = 0; i < 3 / SIM_DT; i++) {
      stepPlayer(s, { moveX: -1, moveZ: 0, yaw: -Math.PI / 2, pitch: 0, buttons: 0 }, SIM_DT, map);
      top = Math.max(top, s.y);
    }
    assert.ok(top > p.h * 0.85, `sube la loma de ${p.h} m (llegó a ${top.toFixed(2)})`);
    assert.equal(map.getSurfaceAt(x, z), 5, 'la loma es arena');
  }
  // Ningún árbol del monte dentro de bodegas, patios, vías, montañas de arena o tanques de la zona industrial
  const prof = MALECON_DATA.sectors.south.roadProfile;
  for (const t of map.maleconData.boundary.innerTrees) {
    const gcx = (t.x + t.z) * Math.SQRT1_2;
    const gcz = (-t.x + t.z) * Math.SQRT1_2;
    const lcx = U.segmentToLocalCx(south, gcx);
    const lcz = gcz - south.shift[1];
    assert.equal(L.southIndustrialBlocked(prof, lcx, lcz - L.sampleRoadProfileCz(prof, lcx), 2), false, `árbol en la zona industrial (${gcx.toFixed(0)}, ${gcz.toFixed(0)})`);
  }
});

test('Gran Malecón unido: las partes que se mueven chocan donde se dibujan (chocones, sillas, barco, tablero levantado, rueda y carrusel)', async () => {
  const L = await import('../shared/map/maleconSouthLayout.js');
  const U = await import('../shared/map/maleconUnified.js');
  const MV = await import('../shared/map/maleconMovingColliders.js');
  const { resolveSlidingHorizontal } = await import('../shared/physics/collision.js');
  const { stepPlayer, createPlayerKinematicState } = await import('../shared/physics/playerController.js');
  const { SIM_DT, PLAYER_STATE } = await import('../shared/config.js');
  const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
  const profile = MALECON_DATA.sectors.south.roadProfile;
  const southSeg = U.UNIFIED_SEGMENTS.find((s) => s.key === 'south');
  const M = U.segmentWorldMatrix(southSeg);
  /** Marco del sector sur → mundo del mapa unido */
  const toWorld = (x, z) => [M[0] * x + M[2] * z + M[3], M[8] * x + M[10] * z + M[11]];
  const sectorAt = (cx, off) => toWorld(...L.corridorToWorldXZ(cx, L.sampleRoadProfileCz(profile, cx) + off));
  const moving = map.colliders.allColliders.filter((c) => c.meta?.moving);
  const find = (ride, index) => moving.find((c) => c.meta.ride === ride && c.meta.index === index);
  // Rapier no las carga como estáticas (quedarían quietas en su primera posición)
  assert.ok(moving.length > 600 && moving.every((c) => !c.meta.dead), 'piezas móviles registradas');

  // 1. Carro chocón: en dos momentos del reloj está donde lo dibuja el cliente y quien camina contra él no lo atraviesa
  const car = find('bumper_car', 0);
  const seen = [];
  for (const t of [7, 31]) {
    map.updateSouthClock(t);
    const p = MV.southBumperCarPose(profile, 0, t);
    const [ex, ez] = toWorld(p.x, p.z);
    assert.ok(Math.hypot(car.x - ex, car.z - ez) < 1e-6, `t=${t}: el carro choca donde se dibuja`);
    seen.push([car.x, car.z]);
    // Desde 3 m, caminando derecho hacia el carro durante 1.5 s
    const b = L.SOUTH_CITY.park.bumper;
    const [ax, az] = sectorAt((b.cx0 + b.cx1) / 2, (b.off0 + b.off1) / 2);
    const away = Math.atan2(car.x - ax, car.z - az);
    const sx = car.x - Math.sin(away) * 3;
    const sz = car.z - Math.cos(away) * 3;
    const s = createPlayerKinematicState({ x: sx, y: map.getGroundHeightAt(sx, sz, 2), z: sz, state: PLAYER_STATE.GROUND, onGround: true });
    let minD = Infinity;
    for (let i = 0; i < 1.5 / SIM_DT; i++) {
      const yaw = Math.atan2(car.x - s.x, car.z - s.z);
      stepPlayer(s, { moveX: 0, moveZ: 1, yaw, pitch: 0, buttons: 0 }, SIM_DT, map);
      minD = Math.min(minD, Math.hypot(s.x - car.x, s.z - car.z));
    }
    assert.ok(minD > car.r + 0.2, `t=${t}: el carro chocón no se atraviesa (llegó a ${minD.toFixed(2)} m)`);
  }
  assert.ok(Math.hypot(seen[0][0] - seen[1][0], seen[0][1] - seen[1][1]) > 2, 'el carro se movió entre los dos momentos');
  // Donde estaba antes ya no hay carro: se pasa libre
  const free = resolveSlidingHorizontal(map, seen[0][0], 0.08, seen[0][1], 0.4, 1.8);
  assert.ok(Math.hypot(free.x - seen[0][0], free.z - seen[0][1]) < 0.3 || Math.hypot(free.x - car.x, free.z - car.z) > 2, 'el lugar viejo queda libre');

  // 2. Sillas voladoras y barco: giran / se mecen con el mismo reloj que el dibujo
  for (const t of [3, 12.5]) {
    map.updateSouthClock(t);
    const seat = find('swing_seat', 5);
    const sp = MV.southSwingSeatPose(profile, 5, t);
    const [sx, sz] = toWorld(sp.x, sp.z);
    assert.ok(Math.hypot(seat.x - sx, seat.z - sz) < 1e-6 && seat.minY < sp.y && seat.maxY > sp.y);
    const ship = moving.filter((c) => c.meta.ride === 'ship');
    assert.ok(ship.length >= 10);
    const phi = MV.southShipAngle(t);
    const tipY = Math.max(...ship.map((c) => c.maxY));
    const restTop = 3.5 + 1.5; // punta del casco con el barco quieto (centro del casco a 3.5 m del piso)
    if (Math.abs(phi) > 0.5) assert.ok(tipY > restTop + 3, `t=${t}: la punta del barco sube con el vaivén`);
  }

  // 3. Tablero del puente levadizo levantado: no se atraviesa desde ningún lado
  const bat = L.SOUTH_CANALS.find((c) => c.bascule);
  const leafHalf = bat.deckHalf - bat.frame;
  const hingeCx = bat.cx + leafHalf;
  const sweep = (d, off, feetY) => {
    // Recorre la línea del tablero (en cx del sector) a una altura fija, como quien trepa o vuela contra él
    const a = map.southContext.basculeState().angle;
    const leafCx = hingeCx - d * Math.cos(a);
    // El tablero gira rígido alrededor de la bisagra: su ancho es el de la avenida donde estaba abajo (cx - d)
    const cz = L.sampleRoadProfileCz(profile, hingeCx - d) + off;
    const P = (cx) => toWorld(...L.corridorToWorldXZ(cx, cz));
    let [x, z] = P(leafCx - 3);
    for (let k = 1; k <= 30; k++) {
      const [px, pz] = P(leafCx - 3 + (6 * (k - 1)) / 30);
      const [tx, tz] = P(leafCx - 3 + (6 * k) / 30);
      const r = resolveSlidingHorizontal(map, x + tx - px, feetY, z + tz - pz, 0.4, 1.8);
      x = r.x;
      z = r.z;
    }
    // ¿Terminó del otro lado? (cx del sector, sin reflejar)
    const [lx, lz] = [M[0] * (x - M[3]) + M[8] * (z - M[11]), M[2] * (x - M[3]) + M[10] * (z - M[11])];
    return (lx + lz) * Math.SQRT1_2 - leafCx;
  };
  map.southContext.bascule = L.createBasculeControl();
  map.updateSouthClock(100);
  // Con el puente abajo el aire sobre el caño está libre
  assert.ok(sweep(20, 0, 10) > 2, 'abajo: a 10 m de altura no hay nada');
  L.commandBascule(map.southContext.bascule, 100, 'raise');
  const openT = 100 + L.BASCULE_CONTROL.warning + L.BASCULE_CONTROL.raising + 2;
  map.updateSouthClock(openT);
  const st = map.southContext.basculeState();
  assert.equal(st.phase, L.BASCULE_PHASE.OPEN);
  for (const d of [6, 15, 30, 45]) {
    const topY = 0.3 + d * Math.sin(st.angle);
    for (const off of [-8, 0, 8]) {
      assert.ok(sweep(d, off, topY - 1) < 0.2, `levantado: d=${d} off=${off} no se cruza (a ${topY.toFixed(1)} m)`);
    }
  }
  // Desde el agua: quien nada bajo el tablero levantado (desde el medio del caño hacia la bisagra) no pasa al otro lado
  for (const off of [-6, 0, 6]) {
    const cz = L.sampleRoadProfileCz(profile, hingeCx - 10) + off;
    const P = (cx) => toWorld(...L.corridorToWorldXZ(cx, cz));
    let [x, z] = P(hingeCx - 12);
    for (let k = 1; k <= 60; k++) {
      const [px, pz] = P(hingeCx - 12 + (16 * (k - 1)) / 60);
      const [tx, tz] = P(hingeCx - 12 + (16 * k) / 60);
      const r = resolveSlidingHorizontal(map, x + tx - px, map.waterLevel - 0.6, z + tz - pz, 0.4, 1.8);
      x = r.x;
      z = r.z;
    }
    const lcx = ((M[0] * (x - M[3]) + M[8] * (z - M[11]) + M[2] * (x - M[3]) + M[10] * (z - M[11]))) * Math.SQRT1_2;
    assert.ok(lcx < hingeCx, `desde el agua (off ${off}): se queda del lado del caño (${(lcx - hingeCx).toFixed(2)} m)`);
  }
  // De vuelta abajo
  map.southContext.bascule = L.createBasculeControl();
  map.updateSouthClock(openT + 60);
  assert.ok(moving.filter((c) => c.tag === 'bascule_leaf').every((c) => c.enabled === false), 'abajo: el tablero levantado se apaga');

  // 4. Norte: cabinas de la rueda y caballos del carrusel siguen su giro
  const ferris = map.attractions.ferris;
  for (const t of [0, 40]) {
    map.updateSouthClock(t);
    const cab = find('ferris_cabin', 3);
    const pose = getFerrisCabinPose(ferris, 3, t);
    assert.ok(Math.hypot(cab.x - pose.x, cab.z - pose.z) < 1e-6 && Math.abs(cab.minY - pose.floorY) < 1e-6, `t=${t}: cabina 3`);
    const horse = find('carousel_horse', 0);
    const crs = map.attractions.carousel;
    const ang = Math.atan2(horse.z - crs.centerWorld[2], horse.x - crs.centerWorld[0]);
    const exp = Math.atan2(-Math.sin(t * crs.angularSpeed), Math.cos(t * crs.angularSpeed));
    assert.ok(Math.abs(Math.atan2(Math.sin(ang - exp), Math.cos(ang - exp))) < 1e-6, `t=${t}: caballo 0 (${ang.toFixed(3)} vs ${exp.toFixed(3)})`);
  }
  // La plataforma del carrusel es redonda: fuera del círculo (en la esquina de su caja) no hay piso
  const crs = map.attractions.carousel;
  const k = crs.radius * 0.95;
  assert.ok(map.getGroundHeightAt(crs.centerWorld[0] + k, crs.centerWorld[2] + k, 1) < crs.deckY - 0.1, 'esquina sin piso');
  assert.ok(Math.abs(map.getGroundHeightAt(crs.centerWorld[0] + 1.5, crs.centerWorld[2] + 1, 1) - crs.deckY) < 1e-6, 'adentro hay piso');
  map.updateSouthClock(10);
});
