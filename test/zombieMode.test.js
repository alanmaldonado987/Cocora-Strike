// test/zombieMode.test.js
// Modo Zombie: reglas puras (shared/zombieMode.js) y el núcleo en la sala (server/room/zombies.js): rondas, aparición
// con tope, vida y velocidad por ronda, puntos por impacto y por baja, golpes de los zombis y derrota.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ZOMBIE_CONFIG,
  zombiesForRound,
  zombieHpForRound,
  zombiePaceForRound,
  zombieSpeedForRound,
  spawnIntervalForRound,
  killPoints,
  romanNumeral,
  zombieReachable,
  ZOMBIE_PERKS,
  ZOMBIE_POWERUPS,
  zombiePerkCost,
  ZOMBIE_LIMBS,
  zombieLimbHit,
  zombieCrowdScale
} from '../shared/zombieMode.js';
import { GameRoom } from '../server/gameRoom.js';
import { GAME_PHASE, MOVE_MODE, PLAYER_RADIUS, stepCharacterPhysics } from '../shared/mapData.js';
import { S2C } from '../shared/protocol.js';

function playing(humans = 1) {
  const events = [];
  const io = { emit: (ev, data) => events.push({ ev, data }), to: (id) => ({ emit: (ev, data) => events.push({ ev, data, to: id }) }) };
  const r = new GameRoom(io);
  for (let i = 1; i <= humans; i++) r.addHumanPlayer({ id: `p${i}`, emit() {} }, `Jugador ${i}`);
  r.startGame({ zombies: true });
  clearInterval(r.tickInterval);
  return { r, events, p: r.players.get('p1'), zm: r.zombieMatch };
}
const zombiesOf = (r) => [...r.players.values()].filter((p) => p.isZombie);

test('reglas: cantidad, vida, paso y puntos por ronda', () => {
  // Pocos al principio, muchos desde la 10, y siempre más que en la ronda anterior
  assert.ok(zombiesForRound(1) <= 8);
  assert.ok(zombiesForRound(5) <= 20);
  assert.ok(zombiesForRound(10) >= 35);
  for (let r = 2; r <= 30; r++) assert.ok(zombiesForRound(r) > zombiesForRound(r - 1), `ronda ${r}`);
  assert.ok(zombiesForRound(5, 4) > zombiesForRound(5, 1));
  // Vida: 150, +100 por ronda hasta la 9 y ×1,1 después
  assert.equal(zombieHpForRound(1), 150);
  assert.equal(zombieHpForRound(2), 250);
  assert.equal(zombieHpForRound(9), 950);
  assert.equal(zombieHpForRound(10), 1045);
  assert.equal(zombieHpForRound(11), Math.round(950 * 1.1 ** 2));
  // Paso: trotan en las rondas 1-2 y corren desde la 3 (en la primera de cada paso, un tercio va al anterior)
  assert.deepEqual([1, 2, 3, 4, 5, 9].map((r) => zombiePaceForRound(r)), ['jog', 'jog', 'sprint', 'sprint', 'sprint', 'sprint']);
  assert.equal(zombieSpeedForRound(1, 0.9), ZOMBIE_CONFIG.jogSpeed);
  assert.equal(zombieSpeedForRound(1, 0), ZOMBIE_CONFIG.walkSpeed);
  assert.equal(zombieSpeedForRound(2, 0), ZOMBIE_CONFIG.jogSpeed);
  assert.equal(zombieSpeedForRound(3, 0), ZOMBIE_CONFIG.jogSpeed);
  assert.equal(zombieSpeedForRound(4, 0), ZOMBIE_CONFIG.sprintSpeed);
  assert.equal(zombieSpeedForRound(6, 0), ZOMBIE_CONFIG.sprintSpeed);
  assert.ok(spawnIntervalForRound(20) < spawnIntervalForRound(1));
  assert.ok(spawnIntervalForRound(200) >= ZOMBIE_CONFIG.spawnIntervalMinMs);
  assert.equal(killPoints({}), 60);
  assert.equal(killPoints({ headshot: true }), 100);
  assert.equal(killPoints({ melee: true, headshot: true }), 130);
  assert.deepEqual([1, 4, 9, 14, 40].map(romanNumeral), ['I', 'IV', 'IX', 'XIV', 'XL']);
});

test('empieza en el escenario, de noche, con pistola, granadas y 500 puntos; sin bots', () => {
  const { r, p, zm, events } = playing();
  assert.equal(r.phase, GAME_PHASE.PLAYING);
  assert.equal(r.mapId, ZOMBIE_CONFIG.mapId);
  assert.equal(r.timeOfDay, 'night');
  assert.equal(p.zPoints, 500);
  assert.equal(p.equipped, 'pistol');
  assert.ok(p.weapons.pistol.unlocked && p.weapons.pistol.mag > 0);
  assert.equal(p.throwables[ZOMBIE_CONFIG.startGrenadeType], 2);
  assert.equal([...r.players.values()].filter((o) => o.isBot).length, 0);
  assert.equal(zm.round, 0);
  const started = events.find((e) => e.ev === S2C.GAME_STARTED);
  assert.equal(started.data.zombies.round, 0);
  assert.ok(started.data.practiceLoadouts.p1, 'el cliente recibe su inventario');
});

test('rondas: aparecen por la cola con tope de vivos y, al matarlos a todos, viene la pausa y la ronda siguiente', () => {
  const { r, zm, events } = playing();
  let now = zm.nextRoundAt + 1;
  r.updateZombieMode(0.05, now);
  assert.equal(zm.round, 1);
  assert.equal(zm.state, 'fighting');
  assert.equal(zm.roundTotal, zombiesForRound(1, 1));
  // Uno por intervalo, nunca más de maxAlive vivos
  zm.toSpawn = 40;
  for (let i = 0; i < 80; i++) {
    now += ZOMBIE_CONFIG.spawnIntervalMs + 1;
    r.updateZombieMode(0.05, now);
  }
  assert.equal(zombiesOf(r).filter((z) => z.alive).length, ZOMBIE_CONFIG.maxAlive);
  assert.equal(zm.toSpawn, 40 - ZOMBIE_CONFIG.maxAlive);
  for (const z of zombiesOf(r)) {
    assert.equal(z.hp, zombieHpForRound(1));
    assert.ok(ZOMBIE_CONFIG.characters.includes(z.loadout.character));
    const near = Math.hypot(z.x - r.players.get('p1').x, z.z - r.players.get('p1').z);
    assert.ok(near >= ZOMBIE_CONFIG.spawnMinDist - 1, `nace lejos del jugador (${near.toFixed(1)} m)`);
  }
  // Mueren todos y no queda cola: pausa de roundBreakMs y ronda 2
  zm.toSpawn = 0;
  const p = r.players.get('p1');
  for (const z of zombiesOf(r)) r.damagePlayer(z, 99999, p, 'pistol');
  r.updateZombieMode(0.05, now);
  assert.equal(zm.state, 'break');
  assert.ok(events.some((e) => e.ev === S2C.ZOMBIE_ROUND && e.data.cleared && e.data.round === 1));
  r.updateZombieMode(0.05, now + ZOMBIE_CONFIG.roundBreakMs - 100);
  assert.equal(zm.round, 1);
  r.updateZombieMode(0.05, now + ZOMBIE_CONFIG.roundBreakMs + 1);
  assert.equal(zm.round, 2);
  // Los cuerpos se quitan solos
  r.updateZombieMode(0.05, Date.now() + 10000);
  assert.equal(zombiesOf(r).filter((z) => !z.alive).length, 0);
});

test('puntos: +10 por impacto, 60 cuerpo, 100 cabeza y 130 con el machete', () => {
  const { r, p, zm } = playing();
  r.startZombieRound(1, Date.now());
  const fresh = () => r.spawnZombie();
  let z = fresh();
  r.damagePlayer(z, 20, p, 'pistol');
  assert.equal(p.zPoints, 510);
  r.damagePlayer(z, 9999, p, 'pistol');
  assert.equal(p.zPoints, 570, 'la baja no suma además el impacto');
  z = fresh();
  r.damagePlayer(z, 9999, p, 'pistol', true);
  assert.equal(p.zPoints, 670);
  z = fresh();
  r.damagePlayer(z, 9999, p, 'fists');
  assert.equal(p.zPoints, 800);
  assert.equal(zm.kills, 3);
  assert.equal(p.kills, 3);
  assert.equal(r.spendZombiePoints(p, 5000), false);
  assert.equal(r.spendZombiePoints(p, 750), true);
  assert.equal(p.zPoints, 50);
});

test('los jugadores no se hieren entre sí ni los zombis entre ellos', () => {
  const { r, p } = playing(2);
  const q = r.players.get('p2');
  r.startZombieRound(1, Date.now());
  r.damagePlayer(q, 40, p, 'pistol');
  assert.equal(q.hp, 100);
  const a = r.spawnZombie();
  const b = r.spawnZombie();
  r.damagePlayer(b, 40, a, 'zombie');
  assert.equal(b.hp, Math.round(zombieHpForRound(1) * zombieCrowdScale(2).hp)); // con dos jugadores traen más vida
});

test('un zombi camina hasta el jugador y lo golpea: dos golpes lo tumban, y sin nadie en pie termina la partida', () => {
  const { r, p, zm, events } = playing();
  let now = Date.now();
  r.startZombieRound(3, now);
  const z = r.spawnZombie(now);
  // Lo pone a 6 m en campo libre y avanza el tiempo: se acerca
  const d0 = Math.hypot(z.x - p.x, z.z - p.z);
  const all = [...r.players.values()];
  for (let i = 0; i < 40; i++) r.updateZombie(z, 0.05, (now += 50), all);
  assert.ok(Math.hypot(z.x - p.x, z.z - p.z) < d0 - 1, 'se acerca al jugador');
  // A su lado: golpea con enfriamiento
  Object.assign(z, { x: p.x + 0.9, z: p.z, y: p.y });
  r.updateZombie(z, 0.05, (now += 50), all);
  assert.equal(p.hp, 100 - ZOMBIE_CONFIG.hitDamage);
  r.updateZombie(z, 0.05, (now += 50), all);
  assert.equal(p.hp, 100 - ZOMBIE_CONFIG.hitDamage, 'no golpea dos veces seguidas');
  r.updateZombie(z, 0.05, (now += ZOMBIE_CONFIG.hitCooldownMs), all);
  assert.equal(p.alive, false);
  assert.equal(r.phase, GAME_PHASE.ENDED);
  const over = events.find((e) => e.ev === S2C.GAME_OVER);
  assert.equal(over.data.zombies.round, 3);
  assert.equal(over.data.zombies.kills, zm.kills);
});

test('la vida vuelve sola tras un rato sin golpes, y quien cae vuelve en la ronda siguiente', () => {
  const { r, p, zm } = playing(2);
  const q = r.players.get('p2');
  const now = Date.now();
  r.startZombieRound(1, now);
  zm.toSpawn = 0; // solo el zombi de la prueba
  const z = r.spawnZombie(now);
  r.damagePlayer(p, 50, z, 'zombie');
  r.updateZombieMode(1, Date.now() + 1000);
  assert.equal(p.hp, 50, 'aún no');
  r.updateZombieMode(1, Date.now() + ZOMBIE_CONFIG.regenDelayMs + 100);
  assert.ok(p.hp > 50);
  // Cae uno de dos: la partida sigue y vuelve al empezar la ronda 2 con el equipo inicial y sus puntos
  q.zPoints = 1234;
  r.damagePlayer(q, 9999, z, 'zombie');
  assert.equal(q.alive, false);
  assert.equal(r.phase, GAME_PHASE.PLAYING);
  r.damagePlayer(z, 99999, p, 'pistol');
  r.updateZombieMode(0.05, Date.now());
  r.updateZombieMode(0.05, Date.now() + ZOMBIE_CONFIG.roundBreakMs + 50);
  assert.equal(zm.round, 2);
  assert.equal(q.alive, true);
  assert.equal(q.zPoints, 1234);
  assert.equal(q.equipped, 'pistol');
});

test('al volver a la sala o empezar otro modo no queda nada del Modo Zombie', () => {
  const { r } = playing();
  r.startZombieRound(1, Date.now());
  r.spawnZombie();
  r.resetToLobby(false);
  assert.equal(r.zombieMatch, null);
  assert.equal(zombiesOf(r).length, 0);
});

test('barreras: cierran el paso, se compran con puntos de pie junto a ellas y los zombis solo nacen en lo abierto', () => {
  const { r, p, zm, events } = playing();
  const L = ZOMBIE_CONFIG.layout;
  const este = L.barriers.find((b) => b.id === 'este');
  // Se empieza en la franja del centro
  assert.ok(zombieReachable(p.x, zm.opened));
  assert.equal(zombieReachable(este.x + 5, zm.opened), false);
  // El muro está en el mapa y los zombis no nacen detrás
  assert.equal(zm.barriers.get('este').enabled, true);
  for (let i = 0; i < 40; i++) assert.ok(zombieReachable(r.pickZombieSpawn().x, zm.opened));
  // Lejos, o sin puntos, no se compra
  assert.equal(r.handleZombieBuy('p1', 'barrier', 'este'), false);
  p.x = este.x - 1.5;
  p.zPoints = este.cost - 10;
  assert.equal(r.handleZombieBuy('p1', 'barrier', 'este'), false);
  assert.equal(zm.opened.size, 0);
  p.zPoints = este.cost + 40;
  assert.equal(r.handleZombieBuy('p1', 'barrier', 'este'), true);
  assert.equal(p.zPoints, 40);
  assert.equal(zm.barriers.get('este').enabled, false);
  assert.ok(events.some((e) => e.ev === S2C.ZOMBIE_BARRIER && e.data.id === 'este'));
  assert.deepEqual(r.serializeZombieMatch().opened, ['este']);
  // No se compra dos veces, y ahora sí nacen zombis en la franja del este (no más allá)
  p.zPoints = 5000;
  assert.equal(r.handleZombieBuy('p1', 'barrier', 'este'), false);
  const xs = new Set();
  for (let i = 0; i < 200; i++) xs.add(r.pickZombieSpawn().x);
  assert.ok([...xs].some((x) => x > este.x));
  assert.ok([...xs].every((x) => x < L.barriers.find((b) => b.id === 'lejano_este').x));
  // Al salir, el muro queda apagado para la siguiente partida con ese mapa
  const cols = [...zm.barriers.values()];
  r.resetToLobby();
  assert.ok(cols.every((c) => c.enabled === false));
});

test('el muro de una barrera detiene al jugador hasta que se compra', () => {
  const { r, p, zm } = playing();
  const este = ZOMBIE_CONFIG.layout.barriers.find((b) => b.id === 'este');
  const walkEast = () => {
    r.placeOnGround(p, { x: este.x - 3, z: -24, yaw: 0 });
    for (let i = 0; i < 90; i++) stepCharacterPhysics(r.map, p, 5, 0, 1 / 30, 22, PLAYER_RADIUS, r.getParticipantHeight(p));
    return p.x;
  };
  assert.ok(walkEast() < este.x, 'cerrada: no pasa');
  p.x = este.x - 1.5;
  p.zPoints = este.cost;
  assert.equal(r.handleZombieBuy('p1', 'barrier', 'este'), true);
  assert.ok(walkEast() > este.x + 1, 'abierta: pasa');
  assert.ok(zm.opened.has('este'));
});

test('armas de pared: se compra el arma y, si ya se tiene, su munición a mitad de precio', () => {
  const { r, p, events } = playing();
  const w = ZOMBIE_CONFIG.layout.wallWeapons.find((s) => s.weapon === 'revolver');
  assert.equal(r.handleZombieBuy('p1', 'weapon', w.id), false, 'lejos');
  p.x = w.x + 1;
  p.z = w.z;
  p.zPoints = w.cost - 1;
  assert.equal(r.handleZombieBuy('p1', 'weapon', w.id), false, 'sin puntos');
  assert.equal(p.weapons.revolver.unlocked, false);
  p.zPoints = w.cost + w.ammoCost;
  assert.equal(r.handleZombieBuy('p1', 'weapon', w.id), true);
  assert.equal(p.weapons.revolver.unlocked, true);
  assert.ok(p.weapons.revolver.mag > 0);
  // Reemplaza a la pistola (mismo grupo) sin dejarla en el suelo, y queda en la mano
  assert.equal(p.weapons.pistol.unlocked, false);
  assert.equal(p.equipped, 'revolver');
  assert.equal(r.loot.size, 0);
  assert.equal(p.zPoints, w.ammoCost);
  // El inventario nuevo le llega solo a quien compró
  const picked = events.filter((e) => e.ev === S2C.LOOT_PICKED && e.to === 'p1').pop();
  assert.equal(picked.data.weapons.revolver.unlocked, true);
  // Otra vez: munición
  const before = p.reserveAmmo;
  assert.equal(r.handleZombieBuy('p1', 'weapon', w.id), true);
  assert.equal(p.zPoints, 0);
  assert.ok(p.reserveAmmo > before);
  // Un zombi no compra, ni se compra algo que no existe
  assert.equal(r.handleZombieBuy('p1', 'weapon', 'nada'), false);
  assert.equal(r.handleZombieBuy('p1', 'caja', w.id), false);
});

test('caja de armas: por 950 da un arma al azar que no se tiene y la deja en la mano', () => {
  const { r, p } = playing();
  const box = ZOMBIE_CONFIG.layout.mysteryBox;
  const cost = ZOMBIE_CONFIG.costs.mysteryBox;
  p.zPoints = cost * 3;
  assert.equal(r.handleZombieBuy('p1', 'box', 'box'), false, 'lejos');
  p.x = box.x + 1;
  p.z = box.z;
  for (let i = 0; i < 3; i++) {
    // Un arma sustituida por otra del mismo grupo ya no se tiene: puede volver a salir, pero nunca una que se tiene
    const owned = new Set(Object.keys(p.weapons).filter((id) => p.weapons[id].unlocked));
    assert.equal(r.handleZombieBuy('p1', 'box', 'box'), true);
    assert.ok(ZOMBIE_CONFIG.boxWeapons.includes(p.equipped));
    assert.equal(p.weapons[p.equipped].unlocked, true);
    assert.ok(!owned.has(p.equipped), 'no repite un arma que ya tiene');
  }
  assert.equal(p.zPoints, 0);
  assert.equal(r.handleZombieBuy('p1', 'box', 'box'), false, 'sin puntos');
  assert.equal(r.loot.size, 0);
});

test('ventajas: vida 250, daño +50 % y levantarse una vez; se compran una sola vez y se pierden al caer', () => {
  const { r, p, events } = playing();
  const L = ZOMBIE_CONFIG.layout;
  const at = (perk) => {
    const st = L.perkStations.find((s) => s.perk === perk);
    p.x = st.x + 1;
    p.z = st.z;
    return st.id;
  };
  const now = Date.now();
  r.startZombieRound(1, now);
  // Jugando solo, levantarse cuesta menos
  assert.equal(zombiePerkCost('revive', 1), ZOMBIE_PERKS.revive.soloCost);
  assert.equal(zombiePerkCost('revive', 3), ZOMBIE_PERKS.revive.cost);
  p.zPoints = 10000;
  assert.equal(r.handleZombieBuy('p1', 'perk', at('health')), true);
  assert.equal(p.maxHp, ZOMBIE_PERKS.health.maxHp);
  assert.equal(p.hp, ZOMBIE_PERKS.health.maxHp);
  assert.equal(r.handleZombieBuy('p1', 'perk', at('health')), false, 'una sola vez');
  assert.equal(p.zPoints, 10000 - ZOMBIE_PERKS.health.cost);
  const sent = events.filter((e) => e.ev === S2C.ZOMBIE_PERKS && e.to === 'p1').pop();
  assert.deepEqual(sent.data.perks, ['health']);
  assert.equal(sent.data.maxHp, 250);

  // Daño: el mismo golpe quita vez y media
  const z = r.spawnZombie(now);
  r.damagePlayer(z, 20, p, 'pistol', false);
  assert.equal(z.hp, z.maxHp - 20);
  assert.equal(r.handleZombieBuy('p1', 'perk', at('damage')), true);
  r.damagePlayer(z, 20, p, 'pistol', false);
  assert.equal(z.hp, z.maxHp - 20 - 30);

  // Segundo Aire: el golpe que lo tumbaría lo deja en pie con la vida llena, una vez
  assert.equal(r.handleZombieBuy('p1', 'perk', at('revive')), true);
  r.damagePlayer(p, 999, z, 'zombie', false);
  assert.equal(p.alive, true);
  assert.equal(p.hp, p.maxHp);
  assert.equal(p.zPerks.has('revive'), false);
  r.damagePlayer(p, 999, z, 'zombie', false);
  assert.equal(p.alive, true, 'un momento a salvo tras levantarse');
  p.zShieldUntil = 0;
  r.damagePlayer(p, 999, z, 'zombie', false);
  assert.equal(p.alive, false);
  assert.equal(p.zPerks.size, 0, 'al caer se pierden');
  assert.equal(p.maxHp, ZOMBIE_CONFIG.playerHp);
});

test('máquina de mejora: el arma de la mano hace el doble de daño, una vez por arma, y la mejora se va con el arma', () => {
  const { r, p, events } = playing();
  const st = ZOMBIE_CONFIG.layout.upgradeStation;
  const cost = ZOMBIE_CONFIG.costs.upgrade;
  const now = Date.now();
  r.startZombieRound(1, now);
  const z = r.spawnZombie(now);
  p.zPoints = cost * 2;
  assert.equal(r.handleZombieBuy('p1', 'upgrade', 'upgrade'), false, 'lejos');
  p.x = st.x + 1;
  p.z = st.z;
  p.equipped = 'fists';
  assert.equal(r.handleZombieBuy('p1', 'upgrade', 'upgrade'), false, 'el machete no se mejora');
  p.equipped = 'pistol';
  p.weapons.pistol.mag = 1;
  assert.equal(r.handleZombieBuy('p1', 'upgrade', 'upgrade'), true);
  assert.equal(p.zPoints, cost);
  assert.equal(p.weapons.pistol.mag, 15);
  assert.ok(p.reserveAmmo >= ZOMBIE_CONFIG.upgradeReserveAmmo);
  assert.equal(r.handleZombieBuy('p1', 'upgrade', 'upgrade'), false, 'una vez por arma');
  const sent = events.filter((e) => e.ev === S2C.ZOMBIE_PERKS && e.to === 'p1').pop();
  assert.deepEqual(sent.data.upgraded, ['pistol']);
  r.damagePlayer(z, 20, p, 'pistol', false);
  assert.equal(z.hp, z.maxHp - 40);
  // Al cambiarla por otra del mismo grupo, la mejora no pasa al arma nueva
  r.grantZombieWeapon(p, 'revolver');
  assert.equal(p.zUpgraded.size, 0);
});

test('potenciadores: munición llena, tiro mortal, puntos dobles y dinamita; se recogen al pasar y caducan', () => {
  const { r, p, zm, events } = playing();
  let now = Date.now();
  r.startZombieRound(2, now);
  zm.toSpawn = 0;
  const z1 = r.spawnZombie(now);
  const z2 = r.spawnZombie(now);
  const z3 = r.spawnZombie(now);
  const drop = (type) => r.spawnZombiePowerup(type, p.x + 20, p.y, p.z, now);
  const take = (pu) => {
    p.x = pu.x;
    p.z = pu.z;
    r.updateZombieMode(0.05, (now += 50));
  };
  // Lejos no se recoge; al pasar por encima, sí
  const ammo = drop('maxAmmo');
  r.updateZombieMode(0.05, (now += 50));
  assert.equal(zm.powerups.size, 1);
  p.weapons.pistol.mag = 0;
  p.reserveAmmo = 0;
  take(ammo);
  assert.equal(zm.powerups.size, 0);
  assert.equal(p.weapons.pistol.mag, 15);
  assert.equal(p.reserveAmmo, ZOMBIE_POWERUPS.maxAmmo.reserve);
  assert.ok(events.some((e) => e.ev === S2C.ZOMBIE_POWERUP && e.data.action === 'take' && e.data.type === 'maxAmmo'));

  // Puntos dobles
  take(drop('doublePoints'));
  const before = p.zPoints;
  r.damagePlayer(z1, 10, p, 'pistol', false);
  assert.equal(p.zPoints, before + ZOMBIE_CONFIG.points.hit * 2);

  // Tiro mortal: una bala basta
  take(drop('instaKill'));
  r.damagePlayer(z1, 5, p, 'pistol', false);
  assert.equal(z1.alive, false);
  assert.ok(r.serializeZombieMatch().effects.instaKill > 0);

  // Dinamita: mueren los que quedan y da puntos (dobles, que siguen activos)
  const pts = p.zPoints;
  take(drop('nuke'));
  assert.equal(z2.alive || z3.alive, false);
  assert.equal(p.zPoints, pts + ZOMBIE_POWERUPS.nuke.points * 2);

  // Sin recoger, caduca
  const old = drop('nuke');
  p.x += 30;
  r.updateZombieMode(0.05, now + ZOMBIE_CONFIG.powerupLifeMs + 100);
  assert.equal(zm.powerups.has(old.id), false);
  assert.ok(events.some((e) => e.ev === S2C.ZOMBIE_POWERUP && e.data.action === 'expire' && e.data.id === old.id));

  // Al morir un zombi a veces deja uno, con tope por ronda
  zm.rng = () => 0;
  zm.powerupsThisRound = 0;
  for (let i = 0; i < 10; i++) r.maybeDropZombiePowerup({ x: 0, y: 16, z: 0 }, now);
  assert.equal(zm.powerupsThisRound, ZOMBIE_CONFIG.powerupsPerRound);
});

test('extremidades: se pierde la del lado del disparo; sin piernas se arrastra, sin brazos pega menos y en la cabeza muere', () => {
  // Reglas puras: el lado del golpe y, si ya no está, la otra
  assert.equal(zombieLimbHit('leg', 0.1, 0), 'legL');
  assert.equal(zombieLimbHit('leg', -0.1, 0), 'legR');
  assert.equal(zombieLimbHit('arm', 0.1, ZOMBIE_LIMBS.armL), 'armR');
  assert.equal(zombieLimbHit('arm', 0.1, ZOMBIE_LIMBS.armL | ZOMBIE_LIMBS.armR), null);
  assert.equal(zombieLimbHit('chest', 0.1, 0), null);

  const { r, p, events } = playing();
  r.startZombieRound(1, Date.now());
  const z = r.spawnZombie();
  z.maxHp = 1000;
  z.hp = 1e7; // para que no muera mientras se le quitan las cuatro
  z.yaw = 0;
  const need = z.maxHp * ZOMBIE_CONFIG.limbs.hpFraction;
  const at = (dx) => ({ x: z.x + dx, y: z.y + 0.5, z: z.z });
  // Un tiro flojo en la pierna izquierda no la arranca; al pasar del umbral, sí, y se avisa a los clientes
  r.damagePlayer(z, need * 0.6, p, 'pistol', false, at(0.1), null, 'leg');
  assert.equal(z.zLimbs, 0);
  r.damagePlayer(z, need * 0.6, p, 'pistol', false, at(0.1), null, 'leg');
  assert.equal(z.zLimbs, ZOMBIE_LIMBS.legL);
  assert.deepEqual(events.filter((e) => e.ev === S2C.ZOMBIE_LIMB).at(-1).data, { id: z.id, limbs: ZOMBIE_LIMBS.legL });
  assert.equal(r.serializeZombieMatch().limbs[z.id], ZOMBIE_LIMBS.legL);
  // Con una pierna va más lento y sigue de pie
  p.x = z.x + 20;
  p.z = z.z;
  z.zSpeed = 4;
  let x0 = z.x;
  let z0 = z.z;
  for (let i = 0; i < 30; i++) r.updateZombie(z, 1 / 30, Date.now(), [...r.players.values()]);
  const oneLeg = Math.hypot(z.x - x0, z.z - z0);
  assert.ok(oneLeg > 0.5 && oneLeg < 4 * ZOMBIE_CONFIG.limbs.oneLegSpeed + 0.3, `con una pierna avanzó ${oneLeg}`);
  assert.equal(z.isProne, false);
  // Sin las dos se arrastra
  r.damagePlayer(z, need * 1.1, p, 'pistol', false, at(-0.1), null, 'leg');
  assert.equal(z.zLimbs, ZOMBIE_LIMBS.legL | ZOMBIE_LIMBS.legR);
  x0 = z.x;
  z0 = z.z;
  for (let i = 0; i < 30; i++) r.updateZombie(z, 1 / 30, Date.now(), [...r.players.values()]);
  const crawl = Math.hypot(z.x - x0, z.z - z0);
  assert.ok(crawl > 0.2 && crawl < ZOMBIE_CONFIG.limbs.crawlSpeed + 0.2, `arrastrándose avanzó ${crawl}`);
  assert.equal(z.isProne, true);
  assert.equal(z.moveMode, MOVE_MODE.PRONE_CRAWL);
  // Sin brazos pega menos
  p.x = z.x + 0.6;
  p.z = z.z;
  p.hp = p.maxHp = 100;
  r.updateZombie(z, 1 / 30, Date.now(), [...r.players.values()]);
  assert.equal(p.hp, 100 - ZOMBIE_CONFIG.hitDamage);
  r.damagePlayer(z, need * 1.1, p, 'pistol', false, at(0.1), null, 'arm');
  r.damagePlayer(z, need * 1.1, p, 'pistol', false, at(0.1), null, 'arm'); // el izquierdo ya no está: va al derecho
  assert.equal(z.zLimbs, 15);
  p.hp = 100;
  z.ai.nextHitAt = 0;
  r.updateZombie(z, 1 / 30, Date.now(), [...r.players.values()]);
  assert.equal(p.hp, 100 - ZOMBIE_CONFIG.hitDamage * ZOMBIE_CONFIG.limbs.noArmsDamage);
  // En la cabeza muere, por mucha vida que tenga
  r.damagePlayer(z, 5, p, 'pistol', true, null, null, 'head');
  assert.equal(z.alive, false);
});

test('dificultad por jugadores: con más jugadores reales hay más zombis, con más vida, más rápidos y más seguidos', () => {
  assert.deepEqual(zombieCrowdScale(1), { count: 1, hp: 1, hitDamage: 1, speed: 1, paceRounds: 0, maxAlive: ZOMBIE_CONFIG.maxAlive, spawnRate: 1 });
  const four = zombieCrowdScale(4);
  assert.ok(four.count > 3 && four.hp > 1.7 && four.hitDamage > 1.2 && four.speed > 1.1 && four.spawnRate > 2);
  assert.ok(zombieCrowdScale(50).speed <= ZOMBIE_CONFIG.perPlayer.speedMax);
  assert.ok(zombieCrowdScale(50).maxAlive <= ZOMBIE_CONFIG.perPlayer.maxAliveCap);

  // Solo: los valores base. Con cuatro: todo sube, y el modo no lleva bots
  const solo = playing(1);
  solo.r.startZombieRound(1, Date.now());
  const zs = solo.r.spawnZombie();
  assert.equal(zs.maxHp, zombieHpForRound(1));
  assert.equal(zs.zHit, ZOMBIE_CONFIG.hitDamage);

  const squad = playing(4);
  assert.equal([...squad.r.players.values()].filter((p) => p.isBot).length, 0);
  squad.r.startZombieRound(1, Date.now());
  assert.ok(squad.zm.roundTotal > solo.zm.roundTotal * 3);
  const zq = squad.r.spawnZombie();
  assert.equal(zq.maxHp, Math.round(zombieHpForRound(1) * four.hp));
  assert.equal(zq.zHit, ZOMBIE_CONFIG.hitDamage * four.hitDamage);
  assert.ok(zq.zSpeed > ZOMBIE_CONFIG.sprintSpeed, 'con cuatro corren ya en la ronda 1');
});
