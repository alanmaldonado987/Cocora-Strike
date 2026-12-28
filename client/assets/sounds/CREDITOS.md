# Créditos de sonido

Sonidos grabados del juego, recortados y convertidos con `tools/build_sounds.py` y `tools/build_sounds_extra.py`
(mono, 16 bits, 32 kHz).
Las fuentes originales están en `Modelos 3D/Sonidos (descargas)/` (fuera de git).
Ojo: el vidrio, el paracaídas y `player/` se recortaron después a mano con ffmpeg; volver a correr
`tools/build_sounds.py` los pisaría con las tomas antiguas. Los disparos (`shots/`) los genera solo
`tools/build_weapon_sounds.mjs` (FLAC; `tools/build_sounds.py` ya no los toca y conserva sus entradas del manifiesto).
El resto de efectos (explosiones, impactos, vainas, recargas, arma blanca, vehículos, pasos, curación, interfaz) los
genera `tools/build_sfx.mjs` en `sfx/` (FLAC mono 48 kHz; 24 kHz los lejanos, ecos y motores) con la tabla
`tools/sound/sfxSources.mjs`: grabaciones de esta lista (las del banco anterior se leen de git, commit 74c720a) más
capas sintetizadas por el propio proyecto (`tools/sound/sfxSynth.mjs`: onda expansiva, modos de metal y latón, granos,
colas, motores, rotor). Las fuentes nuevas de `sfx/` son todas CC0: no hay atribución nueva.

| Uso en el juego | Fuente | Autor | Licencia |
|---|---|---|---|
| Disparos de cada arma (`shots/<arma>_N.flac` cerca, `_own_N` primera persona, `_far_N` lejos, `_sup_N` / `_sup_far_N` con silenciador; FLAC mono 48 kHz, las lejanas 24 kHz, `tools/build_weapon_sounds.mjs` con la tabla `tools/sound/weaponSources.mjs`): pistola = Walther PPQ, revólver = Smith & Wesson 642, escopeta = Benelli Nova, subfusil = Carl Gustav M45, M4A1 = AR-15, AK-47 = AK-47, francotirador = Tikka T3 y Mosin Nagant, M249 = AR-15 (más grave), M2 .50 = Mosin Nagant (más grave). Un solo micrófono por toma, cola de las tomas a media distancia, EQ, capa grave y retumbo sintéticos, mecanismo y silbido del silenciador sintéticos ; también el golpe y la cola real del valle de las explosiones, lanzadores, aturdidora y pasada de bala (`sfx/explosions/`, `sfx/launch/`, `sfx/impacts/flyby_*`) | [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library) | Ben Jaszczak, Brian Nelson, Kevin Heras y Matthew Nanney | CC0 |
| Cuerpo de las explosiones (`sfx/explosions/`, con su compresión deshecha), cortes y golpes del arma blanca (`sfx/melee/`), golpe en carne (`sfx/impacts/imp_flesh_*`) | [150 Combat Sound Effects](https://opengameart.org/node/181502) | OpenGameArt | CC0 |
| Chapuzones (`water/water_splash-*.flac`) | [6 Short water splashes](https://opengameart.org/content/6-short-water-splashes) | qubodup (de pdsounds.org) | CC0 / dominio público |
| Salpicaduras y ahogo (`water/splash*.wav`, `water/drowning.wav`) | [Water Splash and sand footsteps](https://opengameart.org/content/water-splash-and-sand-footsteps) | OpenGameArt | CC0 |
| Ambiente de río (`ambient/river_loop.wav`, recorte de 24 s en bucle) | [Park ambiences](https://opengameart.org/content/park-ambiences) | OpenGameArt | CC0 |
| Ambiente de bosque (`ambient/forest_loop.mp3`) | [Forest Ambience](https://opengameart.org/content/forest-ambience) | OpenGameArt | CC0 |
| Pasos en pasto y piedra (`sfx/steps/step_grass_*`, `sfx/steps/step_stone_*`; la bota de los pasos en chapa `step_metal_*`; impactos en tierra y piedra) | [Fantozzi's Footsteps (Grass/Sand & Stone)](https://opengameart.org/content/fantozzis-footsteps-grasssand-stone) | Fantozzi (subido por qubodup) | CC0 |
| Pasos en madera, piedra, hojas, grava y barro (`sfx/steps/`) | [Different steps on wood, stone, leaves, gravel and mud](https://opengameart.org/content/different-steps-on-wood-stone-leaves-gravel-and-mud) | TinyWorlds | CC0 |
| Puertas que abren y cierran (`doors/door_open_*`, `doors/door_close_*`) | [Door Open, Door Close Set](https://opengameart.org/content/door-open-door-close-set) | qubodup | CC0 |
| Puertas, ropa, recogida, pisadas y clics (`doors/`, `ui/`, clic del detonador; antes también `heal_cloth_*` y `step_sand_*`, hoy de Sonniss) | [50 RPG sound effects](https://opengameart.org/content/50-rpg-sound-effects) | Kenney | CC0 |
| Ventana rota (`glass/glass_break_1.wav`; vidrio de los impactos `sfx/impacts/imp_glass_*`, del choque y de la chatarra del vehículo) | [Glass Burst](https://bigsoundbank.com/glass-burst-s0148.html) | Joseph Sardin (BigSoundBank) | CC0 |
| Pitido de aturdimiento (`player/tinnitus.wav`, recorte de 4 s) | [Tinnitus](https://bigsoundbank.com/tinnitus-s1388.html) | Joseph Sardin (BigSoundBank) | CC0 |
| Grito de dolor (`player/hurt_5.wav`) | [Cry of Pain](https://bigsoundbank.com/cry-of-pain-s2361.html) | Joseph Sardin (BigSoundBank) | CC0 |
| Deslizamiento (`player/slide_*.wav`, recortes de pasos en grava; derrape y frenada en tierra `sfx/vehicles/veh_skid_*`, `veh_brake_*`) | [Footsteps on gravels #2](https://bigsoundbank.com/footsteps-on-gravels-2-s1117.html) | Joseph Sardin (BigSoundBank) | CC0 |
| Salto (`player/jump_*.wav`) | [Jumping on dirt road](https://bigsoundbank.com/jumping-on-dirt-road-1-s1837.html), [Jumping on Grass](https://bigsoundbank.com/jumping-on-grass-1-s1839.html) | Joseph Sardin (BigSoundBank) | CC0 |
| Paracaídas al abrirse (`cloth/parachute_open_1.wav`) | [Flag #3](https://bigsoundbank.com/flag-3-s1789.html) (bandera de nailon sacudida) | Joseph Sardin (BigSoundBank) | CC0 |
| Paracaídas al cerrarse (`cloth/parachute_close_1.wav`) | [Flag in the Wind #2](https://bigsoundbank.com/flag-in-the-wind-2-s1633.html) | Joseph Sardin (BigSoundBank) | CC0 |
| Caída fuerte (`player/body_fall.wav`) | [Body Fall #1](https://bigsoundbank.com/body-fall-1-s2452.html) | Joseph Sardin (BigSoundBank) | CC0 |
| Disparo M249 y M2 .50 (`shots/lmg_m60_1.flac` y `lmg_m60_own_1.flac`; `shots/hmg_m2_2.flac` y `hmg_m2_own_2.flac` son la misma toma 20 % más grave; original en `armas-cc0-analisis/sonidos/legado/`, fuera de git) | [Light Machine Gun](https://opengameart.org/content/light-machine-gun) | KuraiWolf | **CC-BY 4.0** |
| Quejidos al recibir daño (`player/hurt_1..4.wav`) | [DAMAGE SOUNDS (Male) - Audio Pack](https://opengameart.org/content/damage-sounds-male-audio-pack) | VoiceBosch (SoundBiter SFX) | **CC-BY-SA 4.0** |
| Madera rota y rebotes de metal (`doors/door_break_*`, `explosives/grenade_bounce_*`; impactos en madera y metal, choque y chatarra en `sfx/`) | [75 CC0 breaking / falling / hit sfx](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) | rubberduck | CC0 |
| Madera rota y resorte de la anilla (`doors/door_break_*`, anilla de la granada `sfx/explosives/pin_pull_*`) | [100 CC0 metal and wood SFX](https://opengameart.org/content/100-cc0-metal-and-wood-sfx) | rubberduck | CC0 |
| Pasos mojados y en madera, aire, siseo de humo (`sfx/steps/`, impactos en agua, `explosives/`) | [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2) | rubberduck | CC0 |
| Recarga de pistola (antes `sfx/reload/rl_pistol_*`, hoy de Snake; el archivo sigue en git, commit 74c720a) | [Handgun Reload Sound Effect](https://opengameart.org/content/handgun-reload-sound-effect) | zer0_sol | CC0 |
| Recarga de subfusil (`sfx/reload/rl_smg_*`; fusil y bombeo hoy de Snake) | [Gun reload sounds](https://opengameart.org/content/gun-reload-sounds) | SpringySpringo | CC0 |
| Lanzacohetes (motor del cohete en `sfx/launch/launch_rocket_1.flac` y `launch_javelin_1.flac`) | [Missile sound](https://opengameart.org/content/missile-sound) | OpenGameArt | CC0 |
| Fuego del molotov y crepitar en bucle (`explosives/fire_burst_1.wav`, `ambient/fire_loop.flac`) | [Fire Crackling](https://opengameart.org/content/fire-crackling) | AntumDeluge | CC0 |
| Viento de caída libre (`ambient/wind_loop.flac`) | [wind whoosh loop](https://opengameart.org/content/wind-whoosh-loop) | SketchMan3 | CC0 |
| Rugidos de oso y jaguar (`animals/`) y voces de los zombis (`zombies/`, bajadas de tono con `tools/build_zombie_sounds.mjs`) | [80 CC0 creature SFX](https://opengameart.org/content/80-cc0-creature-sfx) | rubberduck | CC0 |
| Música del lobby (`music/epic_boss_battle.ogg`, convertida de WAV a OGG) | [Boss Battle Music](https://opengameart.org/content/boss-battle-music) | Juhani Junkala | CC0 |
| Motor del avión (`plane/prop_loop.flac`) | [Airplane Prop Loop](https://opengameart.org/content/airplane-prop-loop) | jakobthiesen | **CC-BY 3.0** |

## Snake's Authentic Gun Sounds 1 y 2 (uso comercial libre, sin atribución obligatoria)

Paquetes de [F8 Studios](https://f8studios.itch.io/) en itch.io: [Snake's Authentic Gun Sounds](https://f8studios.itch.io/snakes-authentic-gun-sounds) y [Snake's SECOND Authentic Gun Sounds](https://f8studios.itch.io/snakes-second-authentic-gun-sounds). Gratis ("pon tu precio"). La página dice: "All sounds can be used commercially, and credit is not needed". Los originales (WAV, 44,1 kHz estéreo) van fuera del repo, en `~/Downloads/sonidos-snake` (`LIBRARIES.snake`, o la variable `SNAKE_SOUNDS_DIR`). En el repo solo van los recortes procesados.

| Uso en el juego | Toma de Snake |
|---|---|
| Pistola: disparo cercano, propio y cola (`shots/pistol_*`) | 9mm Single, Double Tap y Slow Burst (de las ráfagas, el último tiro) |
| Subfusil: disparo cercano, propio y cola (`shots/smg_*`) | 9mm Spray y Burst (el último tiro), y Spray Isolated |
| Pistola y subfusil con silenciador (`shots/pistol_sup_*`, `smg_sup_*`) | 9mm Isolated (Single, Double Tap, Spray, Burst, Slow Burst), con la corredera de "9mm Pistol Slide Release" y el cerrojo de "AR Bolt Release" |
| M4A1 | 556 Single, Double Tap y Burst |
| AK-47 | 762x39 Single, Double Tap y Burst |
| Escopeta | 20 Gauge Single y Double Tap, más graves |
| Francotirador | 762x54r Single y 308 Single, más graves |
| M60 | 308 Burst, Slow Burst y Double Tap |
| M2 .50 | 308 y 762x54r, mucho más graves |
| Recargas (`sfx/reload/rl_pistol_*`, `rl_ar_*`, `rl_ak_*`, `rl_sniper_*`, `rl_revolver_*`, `rl_shell_insert`), bombeo (`mech_shotgun_pump`), cerrojo (`mech_sniper_bolt`) y gatillo vacío (`dry_fire`) | 9mm Pistol Reload, Slide Release y Dry Fire; AR Reload, Charging Handle; AK Reload, Rack; 308 Magazine y Bolt Cycle; Pump Reload y Shell Load; 44 Magnum Open, Eject, Single Load y Close Cylinder |

Las tomas lejanas sin silenciador (`_far_N`) y el revólver siguen saliendo de la FFSL. Solo la pistola y el subfusil tienen tomas con silenciador (tabla de abajo): Snake solo grabó de cerca y no trae disparo de revólver.

## Sonniss #GameAudioGDC 2019 (licencia propia de Sonniss, sin atribución obligatoria)

Grabaciones del paquete gratuito Sonniss #GameAudioGDC 2019. Su licencia permite usarlas en juegos personales y
comerciales sin atribución, editarlas y distribuirlas dentro del proyecto. No se pueden vender sueltas ni reclamar su
autoría. Aquí solo entran los recortes procesados por `tools/build_sfx.mjs`. Los originales se guardan fuera del repo,
en `~/Downloads/sonidos-sonniss-gdc/2019` (variable `SONNISS19_DIR`, biblioteca `sonniss19` de
`tools/sound/weaponSources.mjs`). Se bajaron del espejo público que enlaza sonniss.com
(`ftpmirror.your.org/pub/misc/sonniss2019`), solo los archivos usados.

| Uso en el juego | Biblioteca (autor) |
|---|---|
| Pasos en tierra y grava, al caminar y al correr (`sfx/steps/step_sand_*`, `step_sand_run_*`); tierra bajo los pasos de pasto al correr (`step_grass_run_*`) | PMSFX - STEPS Dirt & Gravel (PMSFX) |
| Botas trotando en chapa (`sfx/steps/step_metal_run_*`) | Ultimate Footstep Collection (Studio 23) |
| Caída del cuerpo en tierra, concreto, madera y metal (`sfx/body/body_fall_*`) | Bodyfall (Red Libraries) |
| Tajo del arma blanca (`sfx/melee/melee_swing_*`) y golpe del puño contra el cuerpo (`melee_hit_*`) | Melee (Rock The Speakerbox) |
| Hoja que entra en el cuerpo (`sfx/melee/melee_hit_*`) y bala que entra en el cuerpo propio (`sfx/melee/hit_body_*`) | Gore (Sound Spark LLC) |
| Ropa y equipo: manos, vendas, recarga y roce al correr y al caer (`sfx/heal/heal_cloth_*` y capas de los pasos de carrera y las caídas) | Bag Foley (Borg Sound) |

## Atribución obligatoria (CC-BY 3.0)

"Airplane Prop Loop" por **jakobthiesen**, publicado en OpenGameArt.org
(https://opengameart.org/content/airplane-prop-loop), con licencia
[Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/). Se usa sin cambios
de contenido; en el juego se le aplican volumen, filtro y tono en tiempo real.

## Atribución obligatoria (CC-BY 4.0)

"Light Machine Gun" por **KuraiWolf**, publicado en OpenGameArt.org
(https://opengameart.org/content/light-machine-gun), con licencia
[Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). Cambios: recortado, pasado a
mono 48 kHz (FLAC), ecualizado, con cola y retumbo añadidos y normalizado; `hmg_m2_2.flac` y `hmg_m2_own_2.flac` además
bajados de tono un 20 %.

## Atribución obligatoria (CC-BY-SA 4.0)

"DAMAGE SOUNDS (Male) - Audio Pack" (grunts 01, 03, 05 y 09) por **VoiceBosch** (SoundBiter SFX library),
publicado en OpenGameArt.org (https://opengameart.org/content/damage-sounds-male-audio-pack), con licencia
[Creative Commons Attribution-ShareAlike 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Cambios:
recortados, pasados a mono 32 kHz y normalizados. Los archivos derivados (`player/hurt_1..4.wav`) se distribuyen
bajo la misma licencia CC-BY-SA 4.0.

BigSoundBank (Joseph Sardin) publica sus sonidos como CC0 / dominio público: no exige atribución, se cita por cortesía.
