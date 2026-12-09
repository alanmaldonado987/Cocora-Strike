"""tools/build_sounds.py

Prepara los sonidos grabados del juego a partir de las descargas de "Modelos 3D/Sonidos (descargas)" (fuera de git):
- Armas (The Free Firearm Sound Library, CC0): de cada toma larga se detectan los disparos por su ataque, se
  eligen los más fuertes y limpios y se recortan con su cola y un fundido. Toma cercana -> shot_<arma>;
  toma a media distancia -> shot_<arma>_far (lo que oyes cuando dispara otro jugador lejos).
- Explosiones, golpes y cortes (150 Combat Sound Effects, CC0; Synthesized explosion, CC0).
- Agua: chapuzones (6 Short water splashes, CC0) y salpicaduras/ahogo (Water Splash and sand footsteps, CC0).
- Ambiente: bucle de río de 24 s sin corte (Park ambiences, CC0) y bosque (Forest Ambience, CC0).
- Motor del avión: Airplane Prop Loop (CC-BY 3.0, ver CREDITOS.md).
Salida: client/assets/sounds/** + manifest.json (lo lee client/js/audio/sampleBank.js).

Todo a mono 16 bits y 32 kHz (WAV, que el navegador decodifica sin códecs). FLAC/MP3 que ya son ligeros se copian.
Uso: python -I tools/build_sounds.py
"""
import csv
import json
import os
import shutil
import wave

import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'Modelos 3D', 'Sonidos (descargas)')
OUT = os.path.join(ROOT, 'client', 'assets', 'sounds')
RATE = 32000
FIRE = os.path.join(SRC, 'armas', 'x', 'Prepared SFX Library')
COMBAT = os.path.join(SRC, 'combate', 'x')

# Arma del juego -> carpetas de la biblioteca (por orden de preferencia)
WEAPONS = {
    'pistol': ['Walther PPQ', 'Bersa'],
    'revolver': ['Smith & Wesson 642'],
    'shotgun': ['Mossberg', 'Model 12'],
    'smg': ['PPSh'],
    'assault_rifle': ['AK-47'],
    'rifle': ['SKS'],
    'sniper': ['Tikka', 'Mosin Nagant'],
}
# Duración máxima de cada disparo recortado (cola incluida)
SHOT_LEN = {'pistol': 0.75, 'revolver': 0.9, 'shotgun': 1.1, 'smg': 0.55, 'assault_rifle': 0.7, 'rifle': 1.0, 'sniper': 1.4}


def read_wav(path):
    w = wave.open(path)
    n, ch, sw, rate = w.getnframes(), w.getnchannels(), w.getsampwidth(), w.getframerate()
    raw = w.readframes(n)
    if sw == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3)
        x = (b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16))
        x = np.where(x >= 1 << 23, x - (1 << 24), x).astype(np.float64) / (1 << 23)
    elif sw == 2:
        x = np.frombuffer(raw, dtype='<i2').astype(np.float64) / 32768
    else:
        raise ValueError(f'{path}: {sw * 8} bits no soportado')
    x = x.reshape(-1, ch).mean(axis=1)
    return x, rate


def resample(x, rate, target=RATE):
    if rate == target:
        return x
    # Filtro paso bajo simple (media móvil) antes de diezmar para evitar aliasing, luego interpolación lineal
    k = max(1, int(round(rate / target)))
    if k > 1:
        x = np.convolve(x, np.ones(k) / k, mode='same')
    t_old = np.arange(len(x)) / rate
    t_new = np.arange(int(len(x) * target / rate)) / target
    return np.interp(t_new, t_old, x)


def write_wav(path, x, peak_db=-1.0):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    peak = np.max(np.abs(x)) or 1
    x = x / peak * (10 ** (peak_db / 20))
    pcm = np.clip(x * 32767, -32768, 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm.tobytes())
    return os.path.relpath(path, OUT).replace('\\', '/')


def fade(x, fin=0.002, fout=0.15):
    n_in, n_out = int(fin * RATE), int(fout * RATE)
    y = x.copy()
    if n_in:
        y[:n_in] *= np.linspace(0, 1, n_in)
    if n_out and len(y) > n_out:
        y[-n_out:] *= np.linspace(1, 0, n_out) ** 2
    return y


def find_shots(x, max_shots, min_gap=0.25):
    """Ataques de disparo: la envolvente cruza un umbral alto tras un tramo tranquilo."""
    env = np.abs(x)
    win = int(0.004 * RATE)
    env = np.convolve(env, np.ones(win) / win, mode='same')
    top = env.max()
    onsets = []
    quiet = int(min_gap * RATE)
    i = 0
    while i < len(env):
        if env[i] > top * 0.35 and (not onsets or i - onsets[-1] > quiet):
            # retroceder hasta el inicio del ataque
            j = i
            while j > 0 and env[j] > top * 0.05:
                j -= 1
            onsets.append(j)
            i += quiet
        else:
            i += 1
    # Los más fuertes primero
    onsets.sort(key=lambda o: -env[o:o + int(0.02 * RATE)].max())
    return sorted(onsets[:max_shots])


def master_sheet():
    rows = {}
    with open(os.path.join(FIRE, 'Prepared Master Sheet.csv'), newline='', encoding='utf-8', errors='ignore') as fh:
        for r in csv.DictReader(fh):
            rows[r['Filename']] = r.get('Description', '')
    return rows


def build_weapons(manifest):
    """OBSOLETO (no se llama): los disparos los genera tools/build_weapon_sounds.mjs."""
    desc = master_sheet()
    for weapon, folders in WEAPONS.items():
        near, far = [], []
        for folder in folders:
            for f in sorted(os.listdir(os.path.join(FIRE, folder))):
                if not f.endswith('.wav'):
                    continue
                d = desc.get(f, '')
                if 'burst' in d:  # ráfagas: se prefieren tomas de disparos sueltos
                    continue
                (near if 'near distance' in d else far).append(os.path.join(FIRE, folder, f))
        for label, files, want in (('', near, 4), ('_far', far, 3)):
            clips = []
            for path in files:
                x, rate = read_wav(path)
                x = resample(x, rate)
                for o in find_shots(x, want):
                    seg = x[max(0, o - int(0.003 * RATE)): o + int(SHOT_LEN[weapon] * RATE)]
                    clips.append(fade(seg, fout=SHOT_LEN[weapon] * 0.35))
                if len(clips) >= want:
                    break
            names = [write_wav(os.path.join(OUT, 'shots', f'{weapon}{label}_{i + 1}.wav'), c) for i, c in enumerate(clips[:want])]
            if names:
                manifest['samples'][f'shot_{weapon}{label}'] = names


def convert(src, dst, max_len=None, peak_db=-1.0, fout=0.05):
    x, rate = read_wav(src)
    x = resample(x, rate)
    if max_len:
        x = x[: int(max_len * RATE)]
    return write_wav(os.path.join(OUT, dst), fade(x, fout=fout), peak_db)


def build_combat(manifest):
    ex = os.path.join(COMBAT, '03_explosions_destruction')
    me = os.path.join(COMBAT, '01_combat_melee')
    pick = lambda d, prefix: sorted(f for f in os.listdir(d) if f.startswith(prefix))
    manifest['samples']['explosion'] = [convert(os.path.join(ex, f), f'explosions/explosion_{i + 1}.wav', fout=0.3) for i, f in enumerate(pick(ex, 'explosion_crunch_'))]
    manifest['samples']['explosion_far'] = [convert(os.path.join(ex, f), f'explosions/rumble_{i + 1}.wav', fout=0.4) for i, f in enumerate(pick(ex, 'low_frequency_explosion_'))]
    manifest['samples']['blast_small'] = [convert(os.path.join(ex, f), f'explosions/blast_{i + 1}.wav') for i, f in enumerate(pick(ex, 'BlastImpact_'))]
    manifest['samples']['melee_swing'] = [convert(os.path.join(me, f), f'melee/slice_{i + 1}.wav') for i, f in enumerate(pick(me, 'knife_slice'))]
    manifest['samples']['melee_hit'] = [convert(os.path.join(me, f), f'melee/hit_{i + 1}.wav') for i, f in enumerate(pick(me, 'impact_punch_heavy_')[:3])]


def copy(src, dst):
    path = os.path.join(OUT, dst)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    shutil.copyfile(src, path)
    return dst


def build_water_and_ambience(manifest):
    sp = os.path.join(SRC, 'agua_splashes', 'x', 'ezwa-water_splash')
    flacs = sorted(f for f in os.listdir(sp) if f.endswith('.flac'))
    manifest['samples']['splash'] = [copy(os.path.join(sp, f), f'water/{f}') for f in flacs]
    playa = os.path.join(SRC, 'agua_playa')
    manifest['samples']['splash_big'] = [convert(os.path.join(playa, f), f'water/{f}') for f in ('splash1.wav', 'splash2.wav')]
    manifest['samples']['drowning'] = [convert(os.path.join(playa, 'drowning.wav'), 'water/drowning.wav', max_len=4.0, fout=0.6)]
    # Río: 24 s del minuto 1 con cruce de 1.5 s entre final e inicio -> bucle sin corte audible
    x, rate = read_wav(os.path.join(SRC, 'rio', 'park_ambience_river.wav'))
    x = resample(x[int(60 * rate): int((60 + 25.5) * rate)], rate)
    xf = int(1.5 * RATE)
    body, tail = x[:-xf].copy(), x[-xf:]
    ramp = np.linspace(0, 1, xf)
    body[:xf] = body[:xf] * np.sqrt(ramp) + tail * np.sqrt(1 - ramp)
    manifest['samples']['amb_river'] = [write_wav(os.path.join(OUT, 'ambient', 'river_loop.wav'), body, peak_db=-3)]
    manifest['samples']['amb_forest'] = [copy(os.path.join(SRC, 'bosque', 'Forest_Ambience.mp3'), 'ambient/forest_loop.mp3')]
    manifest['samples']['plane_engine'] = [copy(os.path.join(SRC, 'avion', 'airplane_prop.flac'), 'plane/prop_loop.flac')]
    manifest['samples']['explosion'].append(copy(os.path.join(SRC, 'explosion', 'synthetic_explosion_1.flac'), 'explosions/synthetic_1.flac'))


def main():
    if os.path.isdir(OUT):
        # shots/ NO: los disparos los genera tools/build_weapon_sounds.mjs (FLAC 48 kHz, ver CREDITOS.md)
        for sub in ('explosions', 'melee', 'water', 'ambient', 'plane'):
            shutil.rmtree(os.path.join(OUT, sub), ignore_errors=True)
    manifest = {'samples': {}}
    # Se conservan las entradas shot_* y sus ganancias de mezcla del manifiesto actual (build_weapons quedó obsoleto:
    # escribía disparos viejos a 32 kHz promediando los dos micrófonos; ya no se llama) y los efectos de sfx/ con sus
    # alias (tools/build_sfx.mjs: mandan sobre las tomas viejas que escribe build_combat)
    manifest_path = os.path.join(OUT, 'manifest.json')
    prev = {}
    keep = {}
    if os.path.isfile(manifest_path):
        with open(manifest_path, encoding='utf-8') as fh:
            prev = json.load(fh)
        keep = {k: v for k, v in prev.get('samples', {}).items() if k.startswith('shot_') or any(f.startswith('sfx/') for f in v)}
        manifest['samples'].update(keep)
        if prev.get('gains'):
            manifest['gains'] = prev['gains']
    build_combat(manifest)
    build_water_and_ambience(manifest)
    manifest['samples'].update(keep)
    for alias in prev.get('aliases', {}):
        manifest['samples'].pop(alias, None)
    if prev.get('aliases'):
        manifest['aliases'] = prev['aliases']
    # Retirados (ahora piezas o alias de sfx/): no vuelven. Después de este script, `node tools/build_sfx.mjs`.
    for name in ('reload_pistol', 'reload_rifle', 'reload_smg', 'reload_shotgun'):
        manifest['samples'].pop(name, None)
    with open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8') as fh:
        json.dump(manifest, fh, indent=1, ensure_ascii=False)
    total = 0
    for dp, _, fs in os.walk(OUT):
        for f in fs:
            total += os.path.getsize(os.path.join(dp, f))
    for k, v in manifest['samples'].items():
        print(f'{k:24s} {len(v)} archivo(s)')
    print(f'TOTAL {total / 1048576:.2f} MB')


if __name__ == '__main__':
    main()
