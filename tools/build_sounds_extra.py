"""tools/build_sounds_extra.py

Segunda tanda de sonidos grabados (todo CC0, ver client/assets/sounds/CREDITOS.md), a partir de
"Modelos 3D/Sonidos (descargas)/extra" (fuera de git): pasos por superficie, puertas, vidrio, madera rota,
recargas, recogida, ropa/paracaídas, viento de caída libre, fuego, humo, cohete, lanzamiento y animales.

Se SUMA al manifiesto que genera tools/build_sounds.py (no toca armas, explosiones, agua ni ambiente).
Cada toma: mono, 32 kHz, sin silencio al inicio/final, pico normalizado y fundido de salida.
Los bucles (viento, fuego) se cierran con un fundido cruzado para que no se note la costura.
Requiere ffmpeg en el PATH (decodifica ogg/flac/wav) y numpy.
Uso: python -I tools/build_sounds_extra.py
"""
import json
import os
import shutil
import subprocess
import wave

import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'Modelos 3D', 'Sonidos (descargas)', 'extra')
OUT = os.path.join(ROOT, 'client', 'assets', 'sounds')
RATE = 32000

FANTOZZI = 'pasos/Fantozzi-footsteps/Fantozzi-footsteps/flac/Fantozzi-{}.flac'
STEPS = 'pasos/DifferentSteps/{}.ogg'
DOORS = 'puertas/qubodup-DoorSet/qubodup-DoorSet/flac/qubodup-{}.flac'
KENNEY = 'rpg/RPGsounds_Kenney/OGG/{}.ogg'
BFH = 'vidrio/sfx_breaking_and_falling/{}.ogg'
METAL = 'metal/100-CC0-wood-metal-SFX/{}.ogg'
SFX100 = 'interfaz/sfx_100_v2/{}.ogg'
CREATURE = 'animales/80-CC0-creature-SFX/{}.ogg'

# nombre lógico -> (lista de fuentes, carpeta de salida, duración máxima en s, pico dB)
ONE_SHOTS = {
    'step_grass': ([FANTOZZI.format(f'Sand{s}{i}') for s in 'LR' for i in (1, 2, 3)] + [STEPS.format('leaves01'), STEPS.format('leaves02')], 'steps', 0.5, -3),
    'step_stone': ([FANTOZZI.format(f'Stone{s}{i}') for s in 'LR' for i in (1, 2, 3)] + [STEPS.format('stone01')], 'steps', 0.45, -3),
    'step_wood': ([STEPS.format(f'wood0{i}') for i in (1, 2, 3)] + [SFX100.format(f'sfx100v2_footstep_wood_0{i}') for i in (1, 2, 3, 4)], 'steps', 0.45, -3),
    'step_sand': ([STEPS.format('gravel'), STEPS.format('mud02')] + [KENNEY.format(f'footstep0{i}') for i in (0, 2, 4, 6, 8)], 'steps', 0.45, -3),
    'step_water': ([SFX100.format(f'sfx100v2_footstep_wet_0{i}') for i in (1, 2, 3)], 'steps', 0.45, -3),
    'door_open': ([DOORS.format(f'DoorOpen0{i}') for i in (1, 2, 3, 4)] + [KENNEY.format('doorOpen_1'), KENNEY.format('doorOpen_2')], 'doors', 1.4, -2),
    'door_close': ([DOORS.format(f'DoorClose0{i}') for i in (1, 2, 3, 4)] + [KENNEY.format(f'doorClose_{i}') for i in (1, 2, 3, 4)], 'doors', 1.0, -2),
    'door_break': ([METAL.format('wood_breaking_01'), METAL.format('wood_breaking_02')] + [BFH.format(f'bfh1_wood_breaking_0{i}') for i in (1, 3)], 'doors', 1.0, -1),
    'glass_break': (['vidrio/glass_breaking.wav'] + [BFH.format(f'bfh1_glass_breaking_0{i}') for i in (1, 3, 4, 6)], 'glass', 1.4, -1),
    'reload_pistol': (['recarga/reload.wav'], 'reload', 1.7, -3),
    'reload_rifle': (['recarga/assaultriflereload1.wav'], 'reload', 1.7, -3),
    'reload_smg': (['recarga/gunreload1.wav'], 'reload', 1.7, -3),
    'reload_shotgun': (['recarga/shotguncock.wav'], 'reload', 0.6, -3),
    'weapon_select': ([KENNEY.format('metalLatch'), KENNEY.format('metalClick')], 'ui', 0.5, -4),
    'pickup': ([KENNEY.format('beltHandle1'), KENNEY.format('beltHandle2'), KENNEY.format('handleSmallLeather'), KENNEY.format('handleSmallLeather2')], 'ui', 0.55, -4),
    'cloth': ([KENNEY.format(f'cloth{i}') for i in (1, 2, 3, 4)], 'cloth', 0.7, -3),
    'parachute_open': ([KENNEY.format('clothBelt'), KENNEY.format('clothBelt2')], 'cloth', 0.8, -2),
    'throw_whoosh': ([SFX100.format('sfx100v2_air_03'), SFX100.format('sfx100v2_air_02')], 'explosives', 0.8, -3),
    'grenade_pin': ([KENNEY.format('metalClick'), METAL.format('metal_spring_01')], 'explosives', 0.6, -4),
    'grenade_bounce': ([BFH.format(f'bfh1_metal_hit_0{i}') for i in (1, 3, 4, 5)], 'explosives', 0.5, -4),
    'smoke_hiss': ([SFX100.format('sfx100v2_air_01')], 'explosives', 2.7, -3),
    'rocket_launch': (['cohete/missile.wav'], 'explosives', 2.7, -1),
    'fire_burst': (['fuego/fire-1.wav'], 'explosives', 1.6, -2),
    'animal_bear': ([CREATURE.format('roar_02'), CREATURE.format('monster_04'), CREATURE.format('troll_01')], 'animals', 1.4, -2),
    'animal_jaguar': ([CREATURE.format('roar_01'), CREATURE.format('roar_03'), CREATURE.format('monster_05')], 'animals', 1.0, -2),
}

# Bucles: (fuente, salida, segundos a usar, fundido cruzado)
LOOPS = {
    'amb_wind': ('viento/wind_woosh_loop.ogg', 'ambient/wind_loop.flac', 5.9, 0.6),
    'amb_fire': ('fuego/fire-1.wav', 'ambient/fire_loop.flac', 2.8, 0.45),
}


def decode(rel):
    """Decodifica cualquier formato con ffmpeg a float mono a RATE Hz."""
    path = os.path.join(SRC, rel)
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'],
        check=True, capture_output=True
    ).stdout
    return np.frombuffer(raw, dtype='<f4').astype(np.float64)


def trim(x, thresh_db=-48):
    """Quita el silencio inicial y final (umbral relativo al pico)."""
    peak = np.max(np.abs(x)) or 1
    thr = peak * 10 ** (thresh_db / 20)
    idx = np.nonzero(np.abs(x) > thr)[0]
    if len(idx) == 0:
        return x
    a = max(0, idx[0] - int(0.004 * RATE))
    return x[a:idx[-1] + 1]


def fade(x, fin=0.003, fout=0.06):
    y = x.copy()
    n_in, n_out = int(fin * RATE), min(len(y) // 3, int(fout * RATE))
    if n_in:
        y[:n_in] *= np.linspace(0, 1, n_in)
    if n_out:
        y[-n_out:] *= np.linspace(1, 0, n_out) ** 2
    return y


def normalize(x, peak_db):
    peak = np.max(np.abs(x)) or 1
    return x / peak * (10 ** (peak_db / 20))


def write_wav(rel, x):
    path = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pcm = np.clip(x * 32767, -32768, 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm.tobytes())
    return rel


def write_flac(rel, x):
    path = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.wav'
    write_wav(os.path.relpath(tmp, OUT), x)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-c:a', 'flac', path], check=True)
    os.remove(tmp)
    return rel


def seamless_loop(x, seconds, xfade):
    """Bucle sin costura: el final se mezcla con el principio (fundido cruzado de igual potencia)."""
    n = min(len(x), int(seconds * RATE))
    x = x[:n]
    k = int(xfade * RATE)
    body = x[:n - k].copy()
    t = np.linspace(0, np.pi / 2, k)
    body[:k] = body[:k] * np.sin(t) + x[n - k:] * np.cos(t)
    return body


def main():
    manifest_path = os.path.join(OUT, 'manifest.json')
    with open(manifest_path, encoding='utf-8') as fh:
        manifest = json.load(fh)
    # Los efectos de sfx/ (tools/build_sfx.mjs) mandan: se conservan sus entradas y sus alias, y no vuelven los nombres
    # retirados (reload_*, grenade_pin, cloth, rocket_launch...: ahora son piezas o alias de sfx/). Después de correr
    # este script hay que correr `node tools/build_sfx.mjs`.
    keep_sfx = {k: v for k, v in manifest['samples'].items() if any(f.startswith('sfx/') for f in v)}
    aliases = manifest.get('aliases', {})
    retired = set(aliases) | {'reload_pistol', 'reload_rifle', 'reload_smg', 'reload_shotgun'}
    for sub in ('steps', 'doors', 'glass', 'reload', 'ui', 'cloth', 'explosives', 'animals'):
        shutil.rmtree(os.path.join(OUT, sub), ignore_errors=True)

    for name, (sources, folder, max_len, peak_db) in ONE_SHOTS.items():
        files = []
        for i, src in enumerate(sources, 1):
            x = trim(decode(src))[: int(max_len * RATE)]
            files.append(write_wav(f'{folder}/{name}_{i}.wav', fade(normalize(x, peak_db))))
        manifest['samples'][name] = files

    for name, (src, out, seconds, xf) in LOOPS.items():
        x = normalize(seamless_loop(decode(src), seconds, xf), -3)
        manifest['samples'][name] = [write_flac(out, x)]

    manifest['samples'].update(keep_sfx)
    for name in retired:
        manifest['samples'].pop(name, None)
    with open(manifest_path, 'w', encoding='utf-8') as fh:
        json.dump(manifest, fh, indent=1, ensure_ascii=False)
    total = 0
    for dp, _, fs in os.walk(OUT):
        total += sum(os.path.getsize(os.path.join(dp, f)) for f in fs)
    for k in list(ONE_SHOTS) + list(LOOPS):
        print(f'{k:16s} {len(manifest["samples"].get(k, []))} archivo(s)')
    print(f'TOTAL sonidos {total / 1048576:.2f} MB')


if __name__ == '__main__':
    main()
