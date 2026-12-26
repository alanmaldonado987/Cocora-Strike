# Progreso: rehacer la textura de `character_novia` (id `novia`)

Decisión de ruta: Meshy **retexture** con `--enable-original-uv true` sobre la malla actual (ya con el rig del juego), y cambiar solo la textura de color en el .glb. Así el rig, los pesos, los dedos y los ajustes de mangas/faldones no se tocan. Meshy CLI ya autenticado (57 créditos al empezar).

Archivos de trabajo: `tools/tmp_character/` (no se sube a git).

- [ ] Fase 1 — Referencia de estilo (Nano Banana no está disponible en esta sesión: ver notas)
- [x] Fase 2 — Retexturizado con Meshy (hecho; ver registro)
- [ ] Fase 3 — Rig (no hace falta: se conserva el actual)
- [x] Fase 4 — Cambio de textura en el .glb (sin Blender: la malla no cambió)
- [x] Fase 5 — Instalada; pruebas de rig y retarget en verde

## Registro
- Capturas «antes»: `tools/tmp_character/antes/` (la Novia se ve gris verdosa y plana, sin rasgos).
- Fase 2 hecha: retexture `01a298cc-8b8c-710f-90a6-4540a80f4d81` terminó bien (2k, `model.glb` en `tools/tmp_character/retex/`). Las UV se conservan vértice a vértice (25 811 de 25 811), así que la textura se puede cambiar sin tocar el rig.
- Resultado: casi blanco liso (sin encaje ni perlas) porque el atlas UV de la malla está hecho de islas sueltas. En el juego se ve igual que la actual. **No se dejó instalada**: `character_novia.glb` quedó como estaba (copia en `tools/tmp_character/character_novia.ORIGINAL.glb`).
- Pendiente de decidir: retexturizar con UV nuevas (más detalle, pero hay que transferir pesos en Blender) o aceptar este resultado.
- La malla actual tiene 24 981 triángulos (el presupuesto pedía 8-18 k, máximo 22 k): no se tocó para no romper los pesos.
- Retexture con UV NUEVAS enviado: task_id `01a298d0-e753-7484-b061-a0d1ba8222e4` (NO relanzar; `meshy retexture wait <id> -o tools/tmp_character/retex2`). Plan: pasar JOINTS/WEIGHTS de la malla original a la nueva por posición exacta (tools/tmp_character/injertar.mjs).
- Resultado del retexture con UV nuevas (`01a298d0-…`, `tools/tmp_character/retex2/`): la geometría coincide (25 770 de 25 811 posiciones), pero la textura es otra vez casi blanco liso (desviación 4/255, sin encaje) y con UV estiradas. **No se injertó ni instaló nada.** `character_novia.glb` sigue igual. Quedan 37 créditos.
- Conclusión: el prompt de texto no da detalle con esta malla (tela lisa sin relieve de encaje). Siguiente intento razonable: `--image-style-url` con una imagen de referencia de la novia (A-pose o foto de vestido), con UV originales para no tocar el rig.
- Retexture con IMAGEN de estilo (`tools/tmp_character/referencia_novia.png`, UV originales): task_id `01a298d4-8697-7001-a34e-f7d0b2b75bf4` (NO relanzar; `meshy retexture wait <id> -o tools/tmp_character/retex3`).
- Retexture con imagen (`01a298d4-…`, `retex3/`): UV originales idénticas (25 811/25 811). Salió gris (media 140): se subió a marfil con `sharp.linear` (media ~215) y se redujo a 1024 JPEG. **Instalada** en `client/assets/models/characters/character_novia.glb` (737 KB; antes 595 KB; 1 skin de 30 huesos, sin cambios de malla). Original en `tools/tmp_character/character_novia.ORIGINAL.glb`. Capturas: `tools/tmp_character/despues3m/`.
- Se ve tela vieja y deshilachada, pero con manchas oscuras que a distancia parecen camuflaje (el atlas UV son islas sueltas). Pendiente de visto bueno del usuario. Quedan ~27 créditos.
- Decisión del usuario: se deja la textura nueva instalada.
