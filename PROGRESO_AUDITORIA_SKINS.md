# Progreso: auditoría individual de skins (20 personajes)

Modo solo análisis. Solo se escribieron este archivo y `AUDITORIA_INDIVIDUAL_SKINS.md`. Los scripts de medición están en la carpeta temporal de la sesión (fuera del repo) y no tocan archivos del juego.
Informe completo y plan de corrección: [AUDITORIA_INDIVIDUAL_SKINS.md](AUDITORIA_INDIVIDUAL_SKINS.md).

## Personajes (id → archivo). Datos: altura de la cabeza en el juego (m) · láminas máx. de piel en los 14 estados · déficit de alcance del brazo con el fusil

Grupo 1
- [x] base → soldier.glb · cabeza 1,744 · 5 láminas (trepar reja) · +3,7 cm (referencia)
- [x] selva → soldier_selva.glb · 1,766 · 28 · +2,7 cm
- [x] oficial → soldier_oficial.glb · 1,762 · 32 · +1,7 cm
- [x] montana → soldier_montana.glb · 1,764 · 27 (26 cm de estiramiento al trepar) · +1,6 cm; cadera +16 cm adelante
- [x] paisa → character_paisa.glb · **1,573** (sombrero infla la caja 20,7 cm) · 52 · **+8,2 cm**

Grupo 2
- [x] guerrillero → character_guerrillero.glb · 1,806 · 35 · +7,6 cm; brazos 42,5/48,5 cm; cadera +13,7 cm
- [x] Abelardo → character_alan.glb · 1,762 · 35 · −0,7 cm
- [x] Petro → character_daniel.glb · 1,766 · 48 · −0,3 cm
- [x] Uribe → character_luis.glb · 1,756 · 38 · +0,2 cm
- [x] garra → character_garra.glb (24 huesos, sin dedos) · 1,753 · 6 · −1,6 cm

Grupo 3
- [x] bollo → character_bollo.glb · 1,719 (pelo/gorro +6,1 cm) · 14 · −1,1 cm
- [x] neblina → character_neblina.glb · 1,765 · 3 · +5,3 cm; 30 000 triángulos
- [x] cunado → character_cunado.glb · 1,758 · 21 · +1,8 cm
- [x] maga → character_maga.glb · 1,668 (sombrero +11,2 cm; escala ×1,148) · 7 · +7,4 cm
- [x] drifter → character_drifter.glb · 1,766 · 38 (25 cm al trepar) · +1,0 cm

Grupo 4
- [x] pibe → character_pibe.glb · 1,747 · 25 · +7,9 cm; brazos 41,9/45,6 cm
- [x] scout → character_scout.glb · 1,765 · 0 · +7,6 cm
- [x] ejecutiva → character_ejecutiva.glb · 1,766 · 31 · +5,7 cm; brazo derecho con 41° más de giro que el izquierdo
- [x] novia → character_novia.glb · 1,764 · **85** (22 cm al trepar) · −3,2 cm; 159 vértices cruzados; cadera +17,9 cm
- [x] operadora → character_operadora.glb · 1,692 (moño +8,8 cm) · 0 · +7,6 cm

## Bloques de análisis
- [x] 1. Fichas individuales (tamaño, desfases y manos, estiramiento)
- [x] 2. Validación cruzada de animaciones (idle fusil/pistola, sprint, salto y trepar, nado, abatido, 5 bailes)
- [x] 3. Propuesta de carpetas (A/B/C) con recomendación
- [x] 4. Entrega: AUDITORIA_INDIVIDUAL_SKINS.md + Top 5

## Cómo se midió (para repetirlo)
- Estático: lectura de cada `.glb` con `@gltf-transform` y `rigProfile.js`/`clipRetarget.js` del juego (escalas, huesos, alturas, giros de reposo, pesos).
- Dinámico: el avatar real de `soldierAvatar.js` en Node (`tools/lib/avatarNode.mjs`), con los 20 cuerpos cargados a la fuerza (`preloadSoldierModel` con todos los ids + `ensureSoldierCharacter`).
- Aviso: `tools/measure_skin_stretch.mjs` carga solo los 3 uniformes del Ejército; los demás personajes caen al soldado base y salen con los mismos números que él. Ver sección 6 del informe.
