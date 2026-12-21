// Consola del juego (F2): lectura de la línea, búsqueda de comandos y cada comando con dependencias falsas
// (client/js/ui/consoleCommands.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  tokenize,
  parseCommandLine,
  findCommand,
  completeCommand,
  runCommandLine,
  findPlayerByName,
  createConsoleCommands
} from '../client/js/ui/consoleCommands.js';

/** Dependencias falsas que apuntan cada llamada en `calls`. */
function fakeDeps(over = {}) {
  const calls = [];
  let settings = { fov: 0, sensitivity: 1, volMaster: 1, showFps: true };
  const players = [
    { id: 'a', name: 'Ana', self: true, host: true },
    { id: 'b', name: 'Bruno' },
    { id: 'c', name: 'Bruna' },
    { id: 'bot1', name: 'Bot Cóndor', isBot: true }
  ];
  const deps = {
    settings: {
      get: () => settings,
      update: (patch) => {
        settings = { ...settings, ...patch };
        calls.push(['settings', patch]);
      },
      fovMin: 60,
      fovMax: 110,
      fovBase: 75
    },
    clear: () => calls.push(['clear']),
    getPosition: () => ({ x: 1.234, y: 20, z: -5 }),
    measurePing: (done) => {
      calls.push(['ping']);
      done();
      return true;
    },
    listPlayers: () => players,
    toggleMute: () => true,
    qualityChoices: () => ['auto', 'minima', 'baja', 'media', 'alta'],
    currentQuality: () => 'media',
    setQuality: (q) => calls.push(['quality', q]),
    toggleCamera: () => 'first',
    sendChat: (t) => calls.push(['chat', t]),
    isHost: () => true,
    inLobby: () => true,
    isPractice: () => false,
    configureBots: (cfg) => calls.push(['bots', cfg]),
    addBot: () => calls.push(['addBot']),
    clearBots: () => calls.push(['clearBots']),
    startGame: (m) => calls.push(['start', m]),
    resetLobby: () => calls.push(['reset']),
    kick: (id) => calls.push(['kick', id]),
    transferHost: (id) => calls.push(['host', id]),
    dummiesHere: () => calls.push(['dummies']),
    now: (() => {
      let t = 0;
      return () => (t += 25);
    })(),
    ...over
  };
  return { deps, calls, getSettings: () => settings };
}

/** Ejecuta una línea y devuelve lo escrito: [[texto, tipo], …]. */
function run(line, deps) {
  const lines = [];
  runCommandLine(line, createConsoleCommands(deps), (text, kind = 'info') => lines.push([text, kind]));
  return lines;
}

test('la línea se parte en palabras; las comillas juntan nombres con espacios y la barra inicial se ignora', () => {
  assert.deepEqual(tokenize('expulsar "Juan Pérez"  ya'), ['expulsar', 'Juan Pérez', 'ya']);
  assert.deepEqual(tokenize("di 'hola mundo'"), ['di', 'hola mundo']);
  assert.deepEqual(parseCommandLine('  /FOV 90 '), { name: 'fov', args: ['90'] });
  assert.equal(parseCommandLine('   '), null);
});

test('los comandos se encuentran por nombre o alias, y Tab completa por el principio', () => {
  const cmds = createConsoleCommands(fakeDeps().deps);
  assert.equal(findCommand('help', cmds)?.name, 'ayuda');
  assert.equal(findCommand('KICK', cmds)?.name, 'expulsar');
  assert.equal(findCommand('nada', cmds), null);
  assert.deepEqual(completeCommand('ca', cmds), ['calidad', 'camara', 'campo']);
  assert.deepEqual(completeCommand('/fo', cmds), ['fov']);
  // Los nombres no se repiten entre comandos ni con los alias de otros
  const all = cmds.flatMap((c) => [c.name, ...(c.aliases || [])]);
  assert.equal(new Set(all).size, all.length);
});

test('un comando desconocido avisa con un error y sugerencias', () => {
  const { deps } = fakeDeps();
  const out = run('fo', deps);
  assert.equal(out[0][1], 'error');
  assert.match(out[0][0], /desconocido/);
  assert.match(out[0][0], /fov/);
});

test('ayuda lista todos los comandos por grupo y explica uno', () => {
  const { deps } = fakeDeps();
  const all = run('ayuda', deps).map(([t]) => t).join('\n');
  for (const name of ['pos', 'ping', 'fov', 'bots', 'iniciar', 'expulsar']) assert.match(all, new RegExp(`\\b${name}\\b`));
  const one = run('ayuda kick', deps);
  assert.match(one[0][0], /^expulsar <nombre>/);
  assert.equal(run('ayuda nada', deps)[0][1], 'error');
});

test('fov, sens y vol: sin argumento dicen el valor; con él lo acotan y lo guardan', () => {
  const { deps, getSettings } = fakeDeps();
  assert.match(run('fov', deps)[0][0], /75°/);
  run('fov 200', deps);
  assert.equal(getSettings().fov, 110 - 75, 'acotado al máximo');
  run('fov 90', deps);
  assert.equal(getSettings().fov, 15);
  run('sens 0,5', deps);
  assert.equal(getSettings().sensitivity, 0.5, 'coma decimal');
  run('vol 40%', deps);
  assert.equal(getSettings().volMaster, 0.4);
  const bad = run('vol mucho', deps);
  assert.equal(bad[0][1], 'error');
  assert.equal(getSettings().volMaster, 0.4, 'no cambia con un valor no válido');
});

test('fps alterna o fija el contador', () => {
  const { deps, getSettings } = fakeDeps();
  run('fps', deps);
  assert.equal(getSettings().showFps, false);
  run('fps on', deps);
  assert.equal(getSettings().showFps, true);
  run('fps off', deps);
  assert.equal(getSettings().showFps, false);
});

test('calidad solo acepta las opciones del equipo (sin tildes)', () => {
  const { deps, calls } = fakeDeps();
  run('calidad Mínima', deps);
  assert.deepEqual(calls.at(-1), ['quality', 'minima']);
  assert.equal(run('calidad ultra', deps)[0][1], 'error');
});

test('pos y ping escriben el resultado; sin partida, pos da error', () => {
  const { deps } = fakeDeps();
  assert.match(run('pos', deps)[0][0], /x 1\.2 {3}y 20\.0 {3}z -5\.0/);
  assert.match(run('ping', deps).map(([t]) => t).join(' '), /25 ms/);
  const { deps: noMatch } = fakeDeps({ getPosition: () => null });
  assert.equal(run('pos', noMatch)[0][1], 'error');
});

test('bots: cantidad y dificultad en cualquier orden, más uno, quitar; acotado a 8', () => {
  const { deps, calls } = fakeDeps();
  run('bots 5 dificil', deps);
  assert.deepEqual(calls.at(-1), ['bots', { botCount: 5, botDifficulty: 'hard' }]);
  run('bots fácil 20', deps);
  assert.deepEqual(calls.at(-1), ['bots', { botDifficulty: 'easy', botCount: 8 }]);
  run('bots mas', deps);
  assert.deepEqual(calls.at(-1), ['addBot']);
  run('bots quitar', deps);
  assert.deepEqual(calls.at(-1), ['clearBots']);
});

test('los comandos de sala piden ser el anfitrión y, los que corresponden, estar en la sala', () => {
  const guest = fakeDeps({ isHost: () => false });
  for (const line of ['bots 3', 'iniciar', 'sala', 'expulsar Bruno', 'anfitrion Bruno']) {
    const out = run(line, guest.deps);
    assert.equal(out[0][1], 'error', line);
    assert.match(out[0][0], /anfitrión/, line);
  }
  assert.equal(guest.calls.length, 0, 'no se manda nada');

  const playing = fakeDeps({ inLobby: () => false });
  assert.match(run('iniciar', playing.deps)[0][0], /sala/);
  run('sala', playing.deps);
  assert.deepEqual(playing.calls.at(-1), ['reset']);
});

test('iniciar acepta los tres modos y nada más', () => {
  const { deps, calls } = fakeDeps();
  run('iniciar', deps);
  run('iniciar practica', deps);
  run('start teams', deps);
  assert.deepEqual(calls.map((c) => c[1]), ['br', 'practice', 'teams']);
  assert.equal(run('iniciar zombis', deps)[0][1], 'error');
});

test('expulsar y anfitrion buscan por nombre (sin ti ni bots) y piden precisión si hay varios', () => {
  const { deps, calls } = fakeDeps();
  run('expulsar bruno', deps);
  assert.deepEqual(calls.at(-1), ['kick', 'b']);
  const ambiguous = run('expulsar Brun', deps);
  assert.match(ambiguous[0][0], /varios/);
  assert.equal(run('expulsar Ana', deps)[0][1], 'error', 'no a uno mismo');
  assert.equal(run('expulsar Bot', deps)[0][1], 'error', 'no a los bots');
  run('host "Bruna"', deps);
  assert.deepEqual(calls.at(-1), ['host', 'c']);
});

test('findPlayerByName: exacto antes que por el principio, y por el principio antes que por el medio', () => {
  const list = [{ id: '1', name: 'Leo' }, { id: '2', name: 'Leonor' }, { id: '3', name: 'Pablo' }];
  assert.equal(findPlayerByName('leo', list).id, '1');
  assert.equal(findPlayerByName('leon', list).id, '2');
  assert.equal(findPlayerByName('abl', list).id, '3');
  assert.throws(() => findPlayerByName('zz', list), /ningún jugador/);
});

test('di manda el mensaje entero; munecos solo en práctica; jugadores lista con etiquetas', () => {
  const { deps, calls } = fakeDeps();
  run('di hola a todos', deps);
  assert.deepEqual(calls.at(-1), ['chat', 'hola a todos']);
  assert.equal(run('di', deps)[0][1], 'error');
  assert.match(run('munecos', deps)[0][0], /Práctica/);
  const practice = fakeDeps({ isPractice: () => true });
  run('muñecos', practice.deps);
  assert.deepEqual(practice.calls.at(-1), ['dummies']);
  const list = run('jugadores', deps).map(([t]) => t);
  assert.match(list[0], /4 jugadores \(3 personas, 1 bots\)/);
  assert.ok(list.some((l) => /Ana \(tú, anfitrión\)/.test(l)));
});

test('un fallo inesperado de un comando se muestra en la consola y no sale', () => {
  const { deps } = fakeDeps({
    toggleMute: () => {
      throw new Error('sin audio');
    }
  });
  const out = run('silencio', deps);
  assert.equal(out[0][1], 'error');
  assert.match(out[0][0], /Error en «silencio»: sin audio/);
});

// ---------- Campo de pruebas ----------

/** Dependencias del campo: comandos enviados al servidor, entorno y vitrinas falsos. */
function fieldDeps(over = {}) {
  const sent = [];
  const env = {
    time: 'mediodia',
    fog: 0.00155,
    clouds: true,
    setTime(n) {
      if (!['amanecer', 'noche'].includes(n)) return false;
      this.time = n;
      return true;
    },
    setFog(d) { this.fog = d; },
    setClouds(on) { this.clouds = on; },
    reset() { this.time = 'mediodia'; }
  };
  const specs = Array(12).fill(null);
  const showcase = {
    count: 12,
    list: () => specs.map((s) => (s ? { ...s } : null)),
    set: (i, spec) => { specs[i] = spec; return true; },
    patch: (i, f) => { if (!specs[i]) return false; specs[i] = { ...specs[i], ...f }; return true; },
    clear: (i) => { if (i == null) specs.fill(null); else specs[i] = null; }
  };
  const fx = [];
  const base = fakeDeps({
    inTestField: () => true,
    inLobby: () => false,
    testFieldCmd: (cmd, args) => { sent.push([cmd, ...args]); return true; },
    environment: () => env,
    timePresets: () => ['amanecer', 'noche'],
    fogPresets: () => ({ no: 0, densa: 0.04 }),
    localFx: (k) => { fx.push(k); return true; },
    showcase: () => showcase,
    showcaseCatalog: () => ({ arma: ['pistol', 'sniper'], personaje: ['base', 'paisa'] }),
    showcaseEmotes: () => ['salsa'],
    startTestField: () => sent.push(['START']),
    ...over
  });
  return { ...base, sent, env, specs, fx };
}

test('campo: solo el anfitrión, en la sala y sin más personas (los bots no cuentan)', () => {
  const solo = fieldDeps({ inTestField: () => false, inLobby: () => true, listPlayers: () => [{ id: 'a', name: 'Ana', self: true }, { id: 'x', name: 'Bot', isBot: true }] });
  assert.equal(run('campo', solo.deps).at(-1)[1], 'ok');
  assert.deepEqual(solo.sent, [['START']]);

  const crowded = fieldDeps({ inTestField: () => false, inLobby: () => true });
  assert.match(run('pruebas', crowded.deps)[0][0], /solo para el anfitrión a solas/);
  assert.equal(crowded.sent.length, 0);

  const guest = fieldDeps({ inTestField: () => false, inLobby: () => true, isHost: () => false, listPlayers: () => [] });
  assert.equal(run('campo', guest.deps)[0][1], 'error');
});

test('fuera del campo de pruebas los trucos no existen', () => {
  const f = fieldDeps({ inTestField: () => false });
  for (const line of ['dios', 'tp base', 'vida 50', 'aparecer bot', 'hora noche', 'vitrina', 'fx humo']) {
    const out = run(line, f.deps);
    assert.equal(out[0][1], 'error', line);
    assert.match(out[0][0], /campo de pruebas/, line);
  }
  assert.equal(f.sent.length, 0);
});

test('los comandos del campo llegan al servidor normalizados (minúsculas, sin tildes)', () => {
  const f = fieldDeps();
  run('aparecer vehiculo TANQUE', f.deps);
  run('spawn bot 3 Pasivo', f.deps);
  run('aparecer animal bear', f.deps);
  run('explosion mina', f.deps);
  run('explosion', f.deps);
  run('dios on', f.deps);
  run('dios', f.deps);
  run('vida 250', f.deps);
  run('dar Halcón', f.deps);
  run('tp vitrinas', f.deps);
  run('tp -85 210', f.deps);
  run('tormenta sí', f.deps);
  run('quitar', f.deps);
  run('dificultad difícil', f.deps);
  run('munecos tiro', f.deps);
  assert.deepEqual(f.sent, [
    ['vehiculo', 'tanque'],
    ['bot', '3', 'pasivo'],
    ['animal', 'bear'],
    ['explosion', 'glb:landmine'],
    ['explosion', 'v2:granada-fragmentacion'],
    ['dios', 'on'],
    ['dios', 'cambiar'],
    ['vida', '250'],
    ['dar', 'halcon'],
    ['tp', 'vitrinas'],
    ['tp', '-85', '210'],
    ['tormenta', 'on'],
    ['quitar', 'todo'],
    ['dificultad', 'dificil'],
    ['munecos', 'tiro']
  ]);
});

test('el uso incorrecto se rechaza en el cliente y no se envía', () => {
  const f = fieldDeps();
  for (const line of ['aparecer cohete', 'vida 0', 'vida 5000', 'dar pistola', 'tp marte', 'tormenta quizas', 'quitar casas', 'aparecer botin "a b"']) {
    assert.equal(run(line, f.deps)[0][1], 'error', line);
  }
  assert.deepEqual(f.sent, []);
});

test('entorno local: hora, niebla, nubes y efectos', () => {
  const f = fieldDeps();
  assert.equal(run('hora noche', f.deps)[0][1], 'ok');
  assert.equal(f.env.time, 'noche');
  assert.equal(run('hora lunes', f.deps)[0][1], 'error');
  run('hora normal', f.deps);
  assert.equal(f.env.time, 'mediodia');
  run('niebla densa', f.deps);
  assert.equal(f.env.fog, 0.04);
  run('niebla 0,01', f.deps);
  assert.equal(f.env.fog, 0.01);
  run('nubes', f.deps);
  assert.equal(f.env.clouds, false);
  run('fx humo', f.deps);
  assert.deepEqual(f.fx, ['humo']);
  assert.equal(run('fx lluvia', f.deps)[0][1], 'error');
});

test('vitrinas: poner, girar, escalar, bailar y vaciar', () => {
  const f = fieldDeps();
  assert.equal(run('vitrina 3 arma SNIPER', f.deps)[0][1], 'ok');
  assert.deepEqual({ type: f.specs[2].type, id: f.specs[2].id }, { type: 'arma', id: 'sniper' });
  assert.equal(run('vitrina 13 arma sniper', f.deps)[0][1], 'error');
  assert.equal(run('vitrina 1 arma bazuca', f.deps)[0][1], 'error');
  run('vitrina 3 giro off', f.deps);
  assert.equal(f.specs[2].spin, false);
  run('vitrina 3 escala 2', f.deps);
  assert.equal(f.specs[2].scale, 2);
  assert.equal(run('vitrina 3 baile salsa', f.deps)[0][1], 'error'); // no es un personaje
  run('vitrina 1 personaje paisa assault_rifle salsa', f.deps);
  assert.deepEqual([f.specs[0].variant, f.specs[0].emote], ['assault_rifle', 'salsa']);
  assert.equal(run('vitrina 1 baile tango', f.deps)[0][1], 'error');
  run('vitrina 1 quitar', f.deps);
  assert.equal(f.specs[0], null);
  run('vitrina quitar todas', f.deps);
  assert.ok(f.specs.every((s) => s === null));
  assert.match(run('vitrina catalogo arma', f.deps)[0][0], /pistol, sniper/);
});
