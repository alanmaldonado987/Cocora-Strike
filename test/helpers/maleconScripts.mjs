// test/helpers/maleconScripts.mjs
// Guiones de Battle Royale en el Gran Malecón para comparar la sala de Rust con la de Node (test/salaRustMalecon.test.js).
// Se graban con recordScriptedMatch (scriptedMatch.mjs), con los rayos de Rapier.

import { C2S } from '../../shared/protocol.js';
import { EXPLOSIVES, EXPLOSIVE_GRAVITY, GAME_PHASE, PLAYER_INPUT_BUTTONS as B, PLAYER_STATE, WEAPONS } from '../../shared/config.js';
import { isFruitTree } from '../../shared/fruitTrees.js';
import { FERRIS_RIDE, ferrisCabinBoardable, ferrisLocalToWorld, getFerrisCabinPose } from '../../shared/map/ferrisRide.js';
import { BASCULE_PHASE } from '../../shared/map/maleconSouthLayout.js';
import { basculeDeckPoint } from './scriptedMatch.mjs';
import { azar, flat, isExplosive, takeOut, useAt, walkTo } from './resurgenceScripts.mjs';
import { peopleOf, startRoyale } from './royaleScripts.mjs';
import { all, attack, fetch, giftsWith, joyride, landAt, VALLE, wait } from './valleScripts.mjs';
import { board, driveTo } from './vehiculoScripts.mjs';

/** El pecho de alguien vivo, para apuntarle. */
const chestOf = ({ p }) => (p.alive ? { x: p.x, y: p.y + 1.1, z: p.z } : null);

/** Un punto del corredor en el mundo: `cx` a lo largo del río y `cz` del río hacia la ciudad. */
export const at = (cx, cz) => ({ x: (cx - cz) * Math.SQRT1_2, z: (cx + cz) * Math.SQRT1_2 });

/** Salta sobre el regalo con un arma de fuego más cercano a `spot`, lo abre y recoge el arma. */
function* landOnGun(ctx, who, spot) {
  const contents = [...ctx.room.loot.values()].flatMap((l) => l.contents ?? []).map((c) => c.type);
  const guns = [...new Set(contents)].filter((w) => WEAPONS[w] && !isExplosive(w) && w !== 'machete' && w !== 'knife');
  const nearest = guns.map((w) => [w, giftsWith(ctx, w, spot).find((l) => !ctx.taken?.has(l.id))]).filter(([, gift]) => gift);
  if (!nearest.length) throw new Error('guion: no hay un regalo con un arma');
  nearest.sort(([, a], [, b]) => flat(a, spot) - flat(b, spot));
  yield* fetch(ctx, who, nearest[0][0], spot);
}

/** Camina al centro de la zona hasta que empiece a cerrarse la segunda fase. */
function* followZone({ room }, who, seen) {
  while (room.phase === GAME_PHASE.PLAYING && who.p.alive) {
    const { storm } = room;
    seen.phases = Math.max(seen.phases ?? 0, storm.phaseIndex);
    const goal = { x: storm.targetCenterX, z: storm.targetCenterZ };
    if (flat(who.p, goal) > 5) walkTo(who, goal);
    else who.client.steps(3, {});
    yield;
  }
}

/** Empieza la partida y dos personas siguen en el avión. */
export const saltoMalecon = () =>
  function* (ctx) {
    yield* startRoyale(ctx, { people: ['h1', 'h2'] });
    for (;;) yield;
  };

/**
 * `maleconAPie`: tres personas saltan del avión (que cruza en diagonal) sobre tres armas; h1 y h2 se cazan y h3 sigue la
 * zona hasta la segunda fase.
 * @param {Record<string, any>} seen
 */
export const maleconAPie = (seen = {}, seed = 3) =>
  function* (ctx) {
    const { room } = ctx;
    yield* startRoyale(ctx, { people: ['h1', 'h2', 'h3'] });
    const [h1, h2, h3] = peopleOf(ctx, ['h1', 'h2', 'h3'], seed);
    seen.plane = { vx: room.plane.vx, vz: room.plane.vz };
    seen.loot = [...room.loot.values()].map(({ x, y, z, type }) => ({ x, y, z, type }));
    seen.vehicles = [...room.vehicles.values()].map(({ x, z, type }) => ({ x, z, type }));
    seen.spawns = room.map.vehicleSpawns;
    seen.water = room.map.waterLevel;
    const hunter = function* (who, foe) {
      yield* landOnGun(ctx, who, { x: 0, z: 0 });
      seen.armed = (seen.armed ?? 0) + 1;
      while (seen.armed < 2) yield;
      yield* attack(ctx, who, () => chestOf(foe), { range: 25 });
      yield* followZone(ctx, who, seen);
    };
    const walker = function* () {
      yield* landOnGun(ctx, h3, { x: room.storm.targetCenterX, z: room.storm.targetCenterZ });
      yield* followZone(ctx, h3, seen);
    };
    yield* all(hunter(h1, h2), hunter(h2, h1), walker());
    for (;;) yield;
  };

/**
 * `maleconRio`: h1 bucea hasta ahogarse y reaparece en el paseo con la vida llena; a h2 lo arrastra la corriente, y h3 le
 * dispara desde la orilla hasta matarlo: de un tiro no se reaparece.
 * @param {Record<string, any>} seen
 */
export const maleconRio = (seen = {}, seed = 5) =>
  function* (ctx) {
    yield* startRoyale(ctx, { people: ['h1', 'h2', 'h3'] });
    const [h1, h2, h3] = peopleOf(ctx, ['h1', 'h2', 'h3'], seed);
    const drown = function* () {
      yield* landAt(ctx, h1, at(-20, -85), 4);
      const { p, client } = h1;
      seen.swam = p.isSwimming;
      for (let i = 0; i < 1500 && !seen.rescued; i++) {
        const before = { hp: p.hp, x: p.x, z: p.z };
        seen.lowest = Math.min(seen.lowest ?? 100, p.hp);
        client.steps(3, { pitch: -0.8, buttons: B.CROUCH });
        yield;
        if (flat(before, p) > 8) seen.rescued = { from: before.hp, hp: p.hp, y: p.y, swims: p.isSwimming, moved: flat(before, p) };
      }
      yield* wait(20);
    };
    const drift = function* () {
      yield* landAt(ctx, h2, at(0, -80), 4);
      const from = { x: h2.p.x, z: h2.p.z };
      for (let i = 0; i < 40; i++) {
        h2.client.steps(3, {});
        yield;
      }
      seen.drift = flat(h2.p, from);
      seen.floats = true;
      while (h2.p.alive) {
        // Contra la corriente, para no irse del alcance de h3
        const home = at(0, -80);
        const yaw = Math.atan2(home.x - h2.p.x, home.z - h2.p.z);
        h2.client.steps(3, flat(h2.p, home) > 2 ? { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw } : { yaw });
        yield;
      }
      seen.died = { swims: h2.p.isSwimming, alive: h2.p.alive };
    };
    const shooter = function* () {
      yield* landOnGun(ctx, h3, at(0, -45));
      while (!seen.floats) yield;
      yield* attack(ctx, h3, () => chestOf(h2), { range: 48 });
    };
    yield* all(drown(), drift(), shooter());
    for (;;) yield;
  };

/** El carro de un tipo que apareció más cerca de `spot`. */
const carNear = (ctx, spot) => [...ctx.room.vehicles.values()].sort((a, b) => flat(a, spot) - flat(b, spot))[0];

/**
 * `maleconCarros`: h1 baja de la avenida y cae al caño con todo y carro; h2 va por el borde hasta que se vuelca, lo
 * endereza y sigue.
 * @param {Record<string, any>} seen
 */
export const maleconCarros = (seen = {}, seed = 6) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startRoyale(ctx, { people: ['h1', 'h2'] });
    const [h1, h2] = peopleOf(ctx, ['h1', 'h2'], seed);
    const plunge = function* () {
      const car = carNear(ctx, at(615, -45));
      yield* board(ctx, h1, car);
      const from = { x: car.x, z: car.z };
      for (const spot of [at(611, -56), at(611, -67), at(604, -78)]) yield* driveTo(h1, car, spot, { max: 8, reach: 3 });
      seen.avenue = flat(car, from);
      yield* driveTo(h1, car, at(630, -82), { ticks: 200 });
      yield* wait(30);
      if (h1.p.vehicleId) send(C2S.VEHICLE_EXIT, 'h1');
      yield* wait(30);
      seen.sunk = { y: car.y, engine: car.engine, swims: h1.p.isSwimming };
    };
    const tip = function* () {
      const car = carNear(ctx, at(597, -41));
      yield* board(ctx, h2, car);
      for (const spot of [at(609, -41), at(611, -57), at(611, -68), at(611, -74)]) yield* driveTo(h2, car, spot, { max: 6, reach: 2.5 });
      yield* driveTo(h2, car, at(613, -92), { max: 2.5, ticks: 200, done: () => car.flipped });
      seen.flipped = car.flipped;
      if (h2.p.vehicleId) send(C2S.VEHICLE_EXIT, 'h2');
      yield* wait(5);
      for (let i = 0; i < 100 && car.flipped; i++) {
        send(C2S.VEHICLE_FLIP, 'h2', { vehicleId: car.id });
        yield;
      }
      seen.righted = !car.flipped;
    };
    yield* all(plunge(), tip());
    seen.done = room.phase;
    for (;;) yield;
  };

/** El árbol en pie más cercano a `spot`; con `fruit`, solo de los que dan fruta. */
export const treeNear = ({ room }, spot, fruit = false) =>
  (room.map.maleconTrees ?? []).filter((t) => !t.destroyed && (!fruit || isFruitTree(t))).sort((a, b) => flat(a, spot) - flat(b, spot))[0];

/** Dónde se le pega a un árbol desde donde está `p`, hasta que cae. */
export const trunk = (tree, p) => () => {
  if (tree.destroyed) return null;
  const d = flat(tree, p) || 1;
  return { x: tree.x + ((p.x - tree.x) / d) * 0.6, y: tree.y + 1, z: tree.z + ((p.z - tree.z) / d) * 0.6 };
};

/** El punto de un objeto que se rompe más cercano a quien le tira, hasta que cae. */
const faceOf = (item, p) => () => {
  if (item.destroyed) return null;
  const c = [...item.colliders].sort((a, b) => boxGap(a, p) - boxGap(b, p))[0];
  return { x: clamp(p.x, c.minX, c.maxX), y: clamp(p.y + 0.9, c.minY, c.maxY), z: clamp(p.z, c.minZ, c.maxZ) };
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const boxGap = (c, p) => Math.hypot(clamp(p.x, c.minX, c.maxX) - p.x, clamp(p.z, c.minZ, c.maxZ) - p.z);

/**
 * `maleconSeRompe`: h1 tumba un árbol a bala, h2 otro a machete y h3 varios con una granada; h4 rompe un quiosco con un C4
 * y h5 el pabellón de cristal a cohetazos. A h6, h1 la hiere y se come los tres racimos de un árbol; vuelve cuando creció
 * uno, y h1 tumba ese árbol con la fruta puesta.
 * @param {Record<string, any>} seen
 */
export const maleconSeRompe = (seen = {}, seed = 7) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6] = peopleOf(ctx, ids, seed);
    const item = (id) => room.map.maleconDestructibles.find((d) => d.id === id);
    const grove = at(-400, -48);
    const fruitTree = treeNear(ctx, at(-394, -48), true);
    const eat = (n) => {
      for (let i = 0; i < n; i++) send(C2S.PICK_FRUIT, 'h6', { treeId: fruitTree.id });
    };
    const shooter = function* () {
      yield* fetch(ctx, h1, 'smg', grove);
      yield* takeOut(ctx, h1, 'smg');
      const palm = treeNear(ctx, h1.p);
      yield* attack(ctx, h1, trunk(palm, h1.p), { range: 12 });
      seen.shot = palm.destroyed;
      while (!seen.waiting) yield;
      yield* attack(ctx, h1, () => (h6.p.hp > 45 ? chestOf(h6) : null), { range: 14 });
      seen.hurt = h6.p.hp;
      while (!seen.regrown) yield;
      yield* attack(ctx, h1, trunk(fruitTree, h1.p), { range: 12 });
      seen.fruitFelled = fruitTree.destroyed;
    };
    const cutter = function* () {
      yield* landAt(ctx, h2, at(-386, 43), 6);
      const tree = treeNear(ctx, h2.p);
      yield* landAt(ctx, h2, tree, 1.7);
      for (let i = 0; i < 100 && !tree.destroyed; i++) {
        useAt(ctx, h2, { x: tree.x, y: tree.y + 1.2, z: tree.z });
        yield;
      }
      seen.cut = tree.destroyed;
    };
    const thrower = function* () {
      yield* fetch(ctx, h3, 'v2:granada-fragmentacion', grove);
      yield* takeOut(ctx, h3, 'throwable', 'v2:granada-fragmentacion');
      const target = treeNear(ctx, at(-436, -30));
      yield* attack(ctx, h3, trunk(target, h3.p), { range: 13, min: 9 });
      yield* wait(80);
    };
    const charge = function* () {
      yield* fetch(ctx, h4, 'v2:bomba-mochila', at(-293, -47));
      yield* takeOut(ctx, h4, 'throwable', 'v2:bomba-mochila');
      const kiosk = item('north:destructible_kiosk_01');
      yield* landAt(ctx, h4, { x: kiosk.pivot[0], z: kiosk.pivot[2] }, 5);
      yield* attack(ctx, h4, () => (room.projectiles.size ? null : faceOf(kiosk, h4.p)()), { range: 3 });
      yield* landAt(ctx, h4, at(-272, -30), 3);
      send(C2S.PLAYER_DETONATE, 'h4');
      yield* wait(5);
      seen.kiosk = kiosk.destroyed;
    };
    const rockets = function* () {
      yield* fetch(ctx, h5, 'rocket_launcher', at(-206, -30));
      yield* takeOut(ctx, h5, 'rocket_launcher');
      const pavilion = item('north:destructible_pabellon_cristal');
      yield* attack(ctx, h5, faceOf(pavilion, h5.p), { range: 40, min: 12 });
      yield* wait(20);
      seen.pavilion = pavilion.destroyed;
    };
    const eater = function* () {
      yield* landAt(ctx, h6, fruitTree, 1.6);
      eat(1); // con la vida llena no la gasta
      yield* wait(20);
      seen.full = fruitTree.fruits;
      seen.waiting = true;
      while (!seen.hurt) yield* wait(1);
      yield* landAt(ctx, h6, fruitTree, 1.6);
      for (let k = 0; k < 4; k++) {
        eat(1);
        yield* wait(8);
      }
      seen.eaten = { fruits: fruitTree.fruits, hp: h6.p.hp };
      while (fruitTree.fruits < 1) yield;
      seen.regrown = true;
    };
    yield* all(shooter(), cutter(), thrower(), charge(), rockets(), eater());
    seen.felled = room.map.maleconTrees.filter((t) => t.destroyed).length;
    for (;;) yield;
  };

/** Hacia dónde y cuánto cocinar la granada `type` para que estalle en el aire lo más cerca posible de `spot`. */
function airburst({ p }, type, spot) {
  const { throwSpeed, fuseMs } = EXPLOSIVES[type];
  const far = flat(p, spot);
  let best = { miss: Infinity };
  for (let e = 0.3; e < 1.5; e += 0.01) {
    const len = Math.hypot(Math.cos(e), Math.sin(e) + 0.16);
    const [vh, vy] = [(Math.cos(e) / len) * throwSpeed, ((Math.sin(e) + 0.16) / len) * throwSpeed];
    for (let t = 0.2; t < 3; t += 0.05) {
      const miss = Math.hypot(vh * t - far, 1.6 + vy * t - (EXPLOSIVE_GRAVITY * t * t) / 2 - (spot.y - p.y));
      if (miss < best.miss) best = { miss, e, t };
    }
  }
  const reach = Math.cos(best.e) * 10;
  const aim = { x: p.x + ((spot.x - p.x) / far) * reach, y: p.y + 1.6 + Math.sin(best.e) * 10, z: p.z + ((spot.z - p.z) / far) * reach };
  return { aim, cookMs: fuseMs - best.t * 1000 };
}

/**
 * `maleconRueda`: h1 y h2 suben a la misma cabina de la Luna del Río y h3 no cabe; h3 abre y cierra su puerta y h2 se baja
 * antes de que suba. h3 toma la siguiente, y h4 la mata adentro. Después, entre h5 y h9 rompen la rueda con granadas que
 * estallan en el aire, con h1 todavía arriba.
 * @param {Record<string, any>} seen
 */
export const maleconRueda = (seen = {}, seed = 8) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, ...bombers] = peopleOf(ctx, ids, seed);
    const { ferris } = room.map.attractions;
    const wheel = room.map.maleconDestructibles.find((d) => d.id === ferris.parentDestructibleId);
    const use = (who, action, cabinIndex) => send(C2S.PLAYER_INTERACT_ATTRACTION, who.id, { attraction: 'ferris', action, cabinIndex });
    /** La cabina que sigue abajo de aquí a `later` segundos y acaba de llegar. */
    const cabinDown = function* (later = 9) {
      for (;;) {
        const now = room.attractionClockSec;
        for (let i = 1; i <= ferris.cabins.length; i++) if (ferrisCabinBoardable(ferris, i, now) && ferrisCabinBoardable(ferris, i, now + later)) return i;
        yield;
      }
    };
    const inFront = (cabin, lx) => ferrisLocalToWorld(ferris, getFerrisCabinPose(ferris, cabin, room.attractionClockSec), lx, FERRIS_RIDE.outZ);
    const queue = { x: ferris.pivotWorld[0], z: ferris.pivotWorld[2] };
    const near = function* (who, lx) {
      yield* landAt(ctx, who, ferrisLocalToWorld(ferris, queue, lx, FERRIS_RIDE.outZ), 0.5);
      (seen.ready ??= new Set()).add(who.id);
    };
    const boarding = function* () {
      yield* all(near(h1, 0.4), near(h2, -0.4), near(h3, 1));
      const cabin = yield* cabinDown();
      for (const who of [h1, h2, h3]) use(who, 'enter', cabin);
      yield;
      seen.slots = [h1, h2, h3].map(({ p }) => p.ridingAttraction?.slot);
      while (h2.p.ridingAttraction.phase !== 'in') yield;
      for (let i = 0; i < 2; i++) {
        use(h3, 'toggle_door', cabin);
        yield* wait(8);
        (seen.door ??= []).push(ferris.cabinDoorsOpen[cabin - 1]);
      }
      use(h2, 'exit', cabin);
      while (h2.p.ridingAttraction) yield;
      seen.gotOff = room.attractionClockSec;
      const next = yield* cabinDown();
      yield* landAt(ctx, h3, inFront(next, 0.3), 0.6);
      use(h3, 'enter', next);
      while (h3.p.ridingAttraction?.phase !== 'in' || ferrisCabinBoardable(ferris, cabin, room.attractionClockSec)) yield;
      yield* wait(60);
      use(h1, 'exit', cabin); // en lo alto no se puede bajar
      yield* wait(3);
      seen.stuckUp = Boolean(h1.p.ridingAttraction);
      yield* wait(40);
      seen.riding = Boolean(h3.p.ridingAttraction);
    };
    const shooter = function* () {
      yield* landOnGun(ctx, h4, queue);
      while (!seen.riding) yield;
      yield* attack(ctx, h4, () => chestOf(h3), { range: 25 });
      seen.shotAboard = { alive: h3.p.alive, y: h3.p.y };
    };
    const hub = { x: wheel.pivot[0], y: wheel.pivot[1] + wheel.size[1] * 0.4, z: wheel.pivot[2] };
    const bomber = function* (who, type) {
      yield* fetch(ctx, who, type, queue);
      yield* takeOut(ctx, who, 'throwable', type);
      const side = ferrisLocalToWorld(ferris, queue, 0, 5);
      yield* landAt(ctx, who, { x: -128, z: -180 }, 5); // rodea la baranda de la fila
      yield* landAt(ctx, who, side, 1.5);
      while (!seen.shotAboard) yield;
      while (!wheel.destroyed && who.p.throwables[type] > 0) {
        const { aim, cookMs } = airburst(who, type, hub);
        useAt(ctx, who, aim, { cookMs });
        yield* wait(70);
      }
    };
    const types = ['v2:bomba-tubo', 'v2:bomba-tubo', 'v2:granada-fragmentacion', 'v2:granada-fragmentacion', 'v2:granada-fragmentacion'];
    let top = 0;
    const watch = function* () {
      while (!wheel.destroyed) {
        top = h1.p.y;
        yield;
      }
    };
    yield* all(boarding(), shooter(), watch(), ...bombers.map((who, k) => bomber(who, types[k])));
    yield* wait(60);
    seen.broken = { destroyed: wheel.destroyed, hp: wheel.hp, riding: Boolean(h1.p.ridingAttraction), y: h1.p.y, alive: h1.p.alive };
    seen.top = top;
    for (;;) yield;
  };

/**
 * `maleconPuente`: h1 sube el puente levadizo desde su caseta con h3 a pie y el carro de h2 encima; la contraorden que da
 * enseguida no cuenta, y después lo baja a mitad de camino y lo vuelve a subir. h4 da vueltas en el carrusel con solo
 * pararse encima y h5 sube y baja con la tecla.
 * @param {Record<string, any>} seen
 */
export const maleconPuente = (seen = {}, seed = 9) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5] = peopleOf(ctx, ids, seed);
    const south = room.map.southContext;
    const [x, z] = basculeDeckPoint();
    const deck = { x, z };
    const along = (d, side = 0) => ({ x: x + (d - side) * Math.SQRT1_2, z: z + (d + side) * Math.SQRT1_2 });
    const ready = new Set();
    const order = (action) => send(C2S.PLAYER_INTERACT_ATTRACTION, 'h1', { attraction: 'bascule', action });
    const phase = () => south.basculeState().phase;
    const operator = function* () {
      const cabin = room.map.basculeCabinWorld;
      yield* landAt(ctx, h1, cabin, 3);
      while (ready.size < 2) yield;
      seen.phases = [phase()];
      order('raise');
      yield* wait(4);
      order('lower'); // a los 0,2 s: no cuenta
      yield* wait(4);
      seen.ignored = phase();
      const until = function* (want, more = 0) {
        while (phase() !== want) yield;
        seen.phases.push(want);
        yield* wait(more);
      };
      yield* until(BASCULE_PHASE.RAISING, 70);
      order('toggle');
      yield* until(BASCULE_PHASE.LOWERING, 30);
      order('raise');
      yield* until(BASCULE_PHASE.OPEN, 30);
      seen.fell = { walker: h3.p.y, car: h2.p.y };
      order('lower');
      yield* until(BASCULE_PHASE.CLOSED);
    };
    const driver = function* () {
      const car = carNear(ctx, at(615, -45));
      yield* board(ctx, h2, car);
      yield* driveTo(h2, car, along(-12), { max: 8, reach: 4 });
      yield* driveTo(h2, car, along(-3), { max: 5, reach: 2.5 });
      seen.carOnDeck = flat(car, deck);
      ready.add('h2');
      while (!seen.fell) {
        h2.client.steps(3, {});
        yield;
      }
    };
    const walker = function* () {
      yield* landAt(ctx, h3, along(4, 1), 1.5);
      ready.add('h3');
      while (!seen.fell) {
        h3.client.steps(3, {});
        yield;
      }
    };
    const { centerWorld, radius } = room.map.attractions.carousel;
    const middle = { x: centerWorld[0], z: centerWorld[2] };
    const angle = ({ p }) => Math.atan2(p.z - middle.z, p.x - middle.x);
    const rider = function* () {
      yield* landAt(ctx, h4, { x: middle.x + radius - 0.7, z: middle.z }, 0.6);
      const from = angle(h4);
      for (let i = 0; i < 60; i++) {
        h4.client.steps(3, {});
        yield;
      }
      seen.turned = Math.abs(angle(h4) - from);
      seen.byItself = !h4.p.ridingAttraction;
    };
    const keyed = function* () {
      const ask = (action) => send(C2S.PLAYER_INTERACT_ATTRACTION, 'h5', { attraction: 'carousel', action });
      yield* landAt(ctx, h5, { x: middle.x - radius - 1.6, z: middle.z }, 1);
      ask('enter');
      yield;
      seen.mounted = h5.p.ridingAttraction?.type;
      for (let i = 0; i < 60; i++) {
        h5.client.steps(3, {});
        yield;
      }
      ask('exit');
      yield;
      seen.dismounted = { riding: Boolean(h5.p.ridingAttraction), far: flat(h5.p, middle) };
    };
    yield* all(operator(), driver(), walker(), rider(), keyed());
    seen.done = true;
    for (;;) yield;
  };

/** Lo que hay para ver: la rueda, el carrusel, la caseta del puente, su tablero, el río, un caño y un árbol con fruta. */
const sights = (ctx) => {
  const { attractions, basculeCabinWorld } = ctx.room.map;
  const [wheel, , wheelZ] = attractions.ferris.pivotWorld;
  const [ride, , rideZ] = attractions.carousel.centerWorld;
  const [deckX, deckZ] = basculeDeckPoint();
  return [{ x: wheel, z: wheelZ }, { x: ride, z: rideZ }, basculeCabinWorld, { x: deckX, z: deckZ }, at(0, -56), at(428, 0), treeNear(ctx, at(0, 0), true)];
};

const pick = (rng, list) => list[Math.floor(rng() * list.length)];

/** Un ánimo de `azar`: va a uno de esos sitios y toca todo lo que tenga a la mano. Si la partida es en otro mapa, va en carro. */
function sightseeing(ctx, who) {
  if (!ctx.room.map.attractions) return void joyride(ctx, who);
  const { id, p, client, rng } = who;
  if (!who.sight || rng() < 0.005) who.sight = pick(rng, sights(ctx).filter(Boolean));
  if (p.vehicleId) return void ctx.send(C2S.VEHICLE_EXIT, id);
  if (rng() < 0.15) ctx.send(C2S.PLAYER_INTERACT_ATTRACTION, id, attractionOrder(rng));
  if (rng() < 0.1) ctx.send(C2S.PICK_FRUIT, id, { treeId: treeNear(ctx, p, true)?.id ?? 0 });
  if (p.state === PLAYER_STATE.GROUND && flat(p, who.sight) > 1.5) return void walkTo(who, who.sight);
  const yaw = Math.atan2(who.sight.x - p.x, who.sight.z - p.z);
  client.steps(3, p.state === PLAYER_STATE.GROUND ? {} : { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw });
}

/** Una orden cualquiera a una atracción cualquiera. */
export const attractionOrder = (rng) => {
  const attraction = pick(rng, ['ferris', 'carousel', 'bascule']);
  const action = pick(rng, attraction === 'bascule' ? ['raise', 'lower', 'toggle'] : ['toggle_door', 'enter', 'exit']);
  return { attraction, action, cabinIndex: 1 + Math.floor(rng() * 24) };
};

/** Lo propio del Battle Royale en el Malecón, para `azar`. */
const MALECON = {
  ...VALLE,
  stray: {
    ...VALLE.stray,
    [C2S.PLAYER_INTERACT_ATTRACTION]: ({ rng }) => attractionOrder(rng),
    [C2S.PICK_FRUIT]: ({ ctx, p }) => ({ treeId: (p && treeNear(ctx, p, true)?.id) ?? 0 })
  },
  moods: [joyride, sightseeing, sightseeing]
};

/** `azarMalecon`: el `azar` del Resurgimiento (resurgenceScripts.mjs), desde el avión. `bots`: cuántos y qué tan difíciles. */
export const azarMalecon = (seen = {}, seed = 1, bots = { botCount: 0 }) => azar(seen, seed, bots, MALECON);
