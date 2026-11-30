# Modelos 3D de época (piloto)

Origen: repositorio **daycoder-dc/CocoraStrike** (proyecto Unity), carpeta `Assets/Resources/Models`.
Los modelos fueron generados con **Meshy**. El repositorio no incluye archivo de licencia: los derechos dependen del
plan de Meshy de quien los generó (plan gratuito = CC BY 4.0 con atribución). **Confirmar con el autor antes de
publicar el juego fuera de la LAN.**

Generados con `bash tools/build_cocora_models.sh "<CocoraStrike>/Assets/Resources/Models"`
(`tools/optimize_glb.py`: solo textura de color, reducida a 512–1024 px; materiales convertidos a toon en el cliente).

| Carpeta | Modelos |
|---|---|
| `characters/` | `soldier.glb` (esqueleto de 24 huesos, 7 clips), `soldier_moves.anim.glb` y `soldier_combat.anim.glb` (solo clips) |
| `loot/` | `ammo_box`, `medkit`, `bandage` |
| `weapons/` | `pistol_9mm`, `revolver_38`, `shotgun`, `smg`, `akm`, `fal`, `sniper_338`, `machete` |
