// tools/build_zombie_sounds.mjs
// Sonidos de los zombis del Modo Zombie (client/assets/sounds/zombies/): gruñidos, ataque, mordisco, dolor y muerte.
// Salen del paquete «80 CC0 creature SFX» que ya usan el oso y el jaguar (Modelos 3D/Sonidos (descargas)/extra/animales/,
// fuera de git), bajados de tono para que suenen a muerto y no a animal. Mono, 16 bits, 32 kHz, como el resto del banco.
// Añade sus entradas `zombie_*` a client/assets/sounds/manifest.json sin tocar las demás.
//   node tools/build_zombie_sounds.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'Modelos 3D', 'Sonidos (descargas)', 'extra', 'animales', '80-CC0-creature-SFX');
const SOUNDS = path.join(ROOT, 'client', 'assets', 'sounds');
const OUT = path.join(SOUNDS, 'zombies');

/** nombre lógico -> [tono (1 = original; menos = más grave y lento), fuentes]. */
const BANK = {
  zombie_groan: [0.7, ['grunt_01', 'grunt_02', 'grunt_03', 'grunt_04', 'grunt_05', 'monster_01', 'monster_02', 'monster_03', 'breath', 'burble_01', 'burble_02', 'troll_02', 'cough_01', 'snore']],
  zombie_attack: [0.78, ['roar_01', 'roar_03', 'monster_05', 'monster_06', 'monster_07', 'scream_01', 'troll_03']],
  zombie_bite: [0.8, ['eat_01', 'eat_02', 'eat_03', 'eat_04']],
  zombie_hurt: [0.72, ['hurt_01', 'hurt_02', 'hurt_03', 'hurt_04', 'hurt_05', 'cough_02']],
  zombie_death: [0.62, ['scream_02', 'howl', 'monster_04', 'burp_01', 'spit_02']]
};

fs.mkdirSync(OUT, { recursive: true });
const manifestPath = path.join(SOUNDS, 'manifest.json');
const manifestText = fs.readFileSync(manifestPath, 'utf8');
const manifest = JSON.parse(manifestText);
const samples = manifest.samples || manifest;

for (const [name, [pitch, sources]] of Object.entries(BANK)) {
  const files = [];
  sources.forEach((src, i) => {
    const input = path.join(SRC, `${src}.ogg`);
    if (!fs.existsSync(input)) throw new Error(`falta la fuente ${input}`);
    const file = `${name}_${i + 1}.wav`;
    // Bajar el tono cambiando la velocidad (más grave y más largo), cortar el silencio del final y fundir la salida
    const filter = [
      'aresample=44100',
      `asetrate=${Math.round(44100 * pitch)}`,
      'aresample=32000',
      'silenceremove=stop_periods=-1:stop_duration=0.25:stop_threshold=-50dB',
      'areverse', 'afade=t=in:d=0.04', 'areverse',
      'alimiter=limit=0.85'
    ].join(',');
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', input, '-ac', '1', '-af', filter, '-c:a', 'pcm_s16le', path.join(OUT, file)]);
    files.push(`zombies/${file}`);
  });
  samples[name] = files;
  console.log(`${name}: ${files.length} variantes`);
}

// Mismo formato que tenía (sangría de 1 y sus saltos de línea) para no ensuciar el diff
const eol = manifestText.includes('\r\n') ? '\r\n' : '\n';
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 1)}\n`.replace(/\n/g, eol));
