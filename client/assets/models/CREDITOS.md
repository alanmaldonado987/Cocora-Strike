# Modelos 3D de época (piloto)

Origen: repositorio **daycoder-dc/CocoraStrike** (proyecto Unity), carpeta `Assets/Resources/Models`.
Autor del repositorio: **daycoder-dc** (commits firmados por Dairo Carrasquilla).
Los modelos fueron generados con **Meshy**.

**Estado de la licencia (revisado el 30/11/2026):** la API de GitHub informa `license: null` (el repositorio es
público pero no declara licencia, y no trae archivo LICENSE). Sin licencia, por defecto el autor conserva todos los
derechos. Además, los derechos de un modelo de Meshy dependen del plan de quien lo generó (en el plan gratuito
los modelos quedan bajo CC BY 4.0, con atribución obligatoria).

**Pendiente:** pedir al autor permiso por escrito (o que añada una licencia al repositorio) antes de publicar el juego
fuera de la LAN. Mientras tanto, uso interno y de pruebas.

Generados con `bash tools/build_cocora_models.sh "<CocoraStrike>/Assets/Resources/Models"`
(`tools/optimize_glb.py`: solo textura de color, reducida a 512–1024 px; materiales convertidos a toon en el cliente).

| Carpeta | Modelos |
|---|---|
| `characters/` | `soldier.glb` (esqueleto de 24 huesos, 7 clips), `soldier_moves.anim.glb` y `soldier_combat.anim.glb` (solo clips) |
| `loot/` | `ammo_box`, `medkit`, `bandage` |
| `weapons/` | `pistol_9mm`, `revolver_38`, `shotgun`, `smg`, `akm`, `fal`, `sniper_338` |

El machete del repo (`machete.glb`) no se usa: es un hacha con el mango perpendicular a la hoja. El juego mantiene
su machete cafetero procedural.
