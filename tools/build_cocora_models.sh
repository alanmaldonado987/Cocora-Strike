#!/usr/bin/env bash
# Genera client/assets/models/ a partir de los GLB originales del repo CocoraStrike (Unity, modelos Meshy).
# Uso: bash tools/build_cocora_models.sh "<ruta>/CocoraStrike (daycoder)/Assets/Resources/Models"
set -euo pipefail
SRC="${1:?ruta a Assets/Resources/Models}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../client/assets/models"
opt() { mkdir -p "$(dirname "$OUT/$2")"; echo "$1 -> $2"; python -I "$HERE/optimize_glb.py" "$SRC/$1" "$OUT/$2" "${@:3}"; }

# Personaje: malla con esqueleto (24 huesos) + clips extra aplicados al mismo esqueleto
opt Characters/soldier_rigged.glb characters/soldier.glb --tex 1024
opt Characters/soldier_moves.glb  characters/soldier_moves.anim.glb --anim-only
opt Characters/soldier_combat.glb characters/soldier_combat.anim.glb --anim-only

# Botín
for m in ammo_box medkit bandage; do opt "Loot/$m.glb" "loot/$m.glb" --tex 512; done

# Armas de época (las que usa el juego hoy, con su equivalente histórico)
for m in pistol_9mm revolver_38 shotgun smg akm fal sniper_338 galil m4_carbine m60 m2_50cal grenade landmine mortar_60mm tatuco combat_knife; do opt "Weapons/$m.glb" "weapons/$m.glb" --tex 512; done

# Edificaciones de época (exteriores con colisión de caja; ver shared/map/eraStructures.js)
for m in tienda church finca_1f lab_shack outpost warehouse rural_house lumber_house camp_shelter andean_ruins barrels; do opt "Structures/$m.glb" "structures/$m.glb" --tex 1024; done

# Fauna (el jaguar del repo es una silueta plana: el juego mantiene su jaguar procedural)
for m in bear capybara condor; do opt "Wildlife/$m.glb" "wildlife/$m.glb" --tex 1024; done

# Texturas de terreno CC0 (calles, senderos, río, roca, tierra y pasto)
python -I "$HERE/build_terrain_textures.py" "$SRC/../Textures/Terrain"
